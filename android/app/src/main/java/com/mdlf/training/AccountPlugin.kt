package com.mdlf.training

import android.content.Context
import android.content.MutableContextWrapper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.security.KeyStore
import java.security.MessageDigest
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Compte MDLF sur Android : connexion avec Google et session gardée chiffrée sur le téléphone, pendant
 * d'AccountPlugin.swift. Côté web : Capacitor.registerPlugin('MdlfAccount') (js/platform/native.js,
 * Native.account ; js/data/account.js). **Mêmes méthodes et mêmes réponses qu'iOS** ; la connexion par
 * code e-mail ne passe pas par ce module (supabase-js seulement), seul son stockage de session y passe.
 *
 * - **Google** : Credential Manager (androidx.credentials) et « Sign in with Google »
 *   (GetSignInWithGoogleOption : la fenêtre du bouton, pas l'invite automatique). Le jeton d'identité
 *   est demandé pour le **client Web** du projet Google (serverClientId, res/values/google_sign_in.xml),
 *   celui que Supabase connaît déjà : son `aud` est accepté par signInWithIdToken. Le client **Android**
 *   (paquet com.mdlf.training + empreinte SHA-1 de la clé qui signe l'app) n'apparaît pas dans le code :
 *   Google vérifie seulement qu'il existe dans le même projet (docs/ANDROID.md, « Client OAuth Android »).
 *   Nonce : comme iOS, le SHA-256 en hexadécimal minuscule part chez Google, le nonce brut chez Supabase
 *   (qui recompare sha256(nonce) au claim `nonce` du jeton). Aucune session Google gardée ici.
 * - **Apple** : pas proposé sur Android (le web ne montre pas le bouton, PT.signInProviders). `signIn`
 *   répond UNAVAILABLE ; `credentialState` répond 'unknown' (rien à demander à Apple ici).
 * - **Session** (getItem / setItem / removeItem, appelés par supabase-js) : chaque valeur est chiffrée en
 *   AES-256-GCM par une clé de l'**Android Keystore** (jamais extractible), puis rangée dans des
 *   SharedPreferences privées (`mdlf_account`). Ce fichier n'est ni dans la sauvegarde Google ni dans le
 *   transfert d'un téléphone à l'autre (res/xml/data_extraction_rules.xml n'inclut que les copies des
 *   séances) ; la clé ne quitterait de toute façon pas l'appareil. Pas d'EncryptedSharedPreferences
 *   (androidx.security-crypto, dépréciée). Différence avec le Trousseau d'iOS : désinstaller l'app efface
 *   la session (il faut se reconnecter après une réinstallation). Valeur illisible (clé perdue après une
 *   restauration du système) : effacée et rendue « rien », supabase-js repasse simplement « non connecté ».
 */
@CapacitorPlugin(name = "MdlfAccount")
class AccountPlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    /** Connexion Google en cours (une seule fenêtre à la fois) */
    private var googleCall: PluginCall? = null

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

    // ── Apple : pas sur Android ─────────────────────────────

    @PluginMethod
    fun signIn(call: PluginCall) {
        call.reject("Connexion avec Apple indisponible sur Android", "UNAVAILABLE")
    }

    @PluginMethod
    fun credentialState(call: PluginCall) {
        call.resolve(JSObject().put("state", "unknown"))
    }

    // ── Google ──────────────────────────────────────────────

    /** Client Web du projet Google (serverClientId) ; null tant qu'il vaut la valeur de remplacement */
    private fun serverClientId(): String? {
        val id = context.getString(R.string.mdlf_google_server_client_id).trim()
        return if (id.endsWith(".apps.googleusercontent.com") && !id.contains("REMPLACER", ignoreCase = true)) id else null
    }

    /** → { available } : bouton Google proposé seulement si le client Web est renseigné */
    @PluginMethod
    fun googleStatus(call: PluginCall) {
        call.resolve(JSObject().put("available", serverClientId() != null))
    }

    /** { nonce } → { idToken }. Fenêtre fermée : CANCELED ; non configuré : UNAVAILABLE ; aucun compte Google : NO_ACCOUNT. */
    @PluginMethod
    fun signInGoogle(call: PluginCall) {
        val raw = call.getString("nonce")
        if (raw.isNullOrEmpty()) { call.reject("Nonce manquant"); return }
        val clientId = serverClientId() ?: run { call.reject("Connexion Google non configurée", "UNAVAILABLE"); return }
        val host = activity ?: run { call.reject("Fenêtre indisponible"); return }
        // Une demande remplacée est annulée : jamais un jeton signé pour l'ancien nonce rendu à la nouvelle
        googleCall?.reject("Remplacée par une nouvelle demande", "CANCELED")
        googleCall = call
        val option = GetSignInWithGoogleOption.Builder(clientId).setNonce(sha256Hex(raw)).build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        scope.launch {
            val answer: Result<String> = try {
                // MutableContextWrapper de l'activité : conseillé par Google (pas de fuite si l'activité est recréée)
                val credential = CredentialManager.create(host).getCredential(MutableContextWrapper(host), request).credential
                if (credential is CustomCredential && credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                    Result.success(GoogleIdTokenCredential.createFrom(credential.data).idToken)
                } else Result.failure(IllegalStateException("Réponse de Google inattendue"))
            } catch (e: GetCredentialCancellationException) {
                Result.failure(Canceled())
            } catch (e: NoCredentialException) {
                Result.failure(NoAccount())
            } catch (e: GetCredentialException) {
                Result.failure(e)
            } catch (e: GoogleIdTokenParsingException) {
                Result.failure(e)
            }
            if (googleCall !== call) return@launch   // remplacée entre-temps : déjà rejetée
            googleCall = null
            answer.fold(
                onSuccess = { token -> call.resolve(JSObject().put("idToken", token)) },
                onFailure = { e ->
                    when (e) {
                        is Canceled -> call.reject("Connexion annulée", "CANCELED")
                        is NoAccount -> call.reject("Aucun compte Google sur ce téléphone", "NO_ACCOUNT")
                        else -> call.reject(e.message ?: "Connexion Google impossible")
                    }
                },
            )
        }
    }

    private class Canceled : Exception()
    private class NoAccount : Exception()

    // ── Session chiffrée (stockage de supabase-js) ──────────

    private fun prefs() = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** { key } → { value: chaîne ou null }. Toute erreur vaut « rien » : supabase-js n'attrape pas une exception de son stockage. */
    @PluginMethod
    fun getItem(call: PluginCall) {
        val key = call.getString("key")
        val stored = key?.let { prefs().getString(it, null) }
        if (key == null || stored == null) { call.resolve(JSObject().put("value", JSONObject.NULL)); return }
        val value = try { decrypt(stored) } catch (e: Exception) { null }
        if (value == null) prefs().edit().remove(key).apply()   // illisible : effacée
        call.resolve(JSObject().put("value", value ?: JSONObject.NULL))
    }

    /** { key, value } : remplace la valeur */
    @PluginMethod
    fun setItem(call: PluginCall) {
        val key = call.getString("key")
        val value = call.getString("value")
        if (key == null || value == null) { call.reject("Clé ou valeur manquante"); return }
        try {
            // commit (et non apply) : la session est sur le disque avant que supabase-js continue
            if (prefs().edit().putString(key, encrypt(value)).commit()) call.resolve() else call.reject("Stockage : écriture impossible")
        } catch (e: Exception) {
            call.reject("Stockage : ${e.javaClass.simpleName}")
        }
    }

    @PluginMethod
    fun removeItem(call: PluginCall) {
        val key = call.getString("key") ?: run { call.resolve(); return }
        prefs().edit().remove(key).commit()
        call.resolve()
    }

    /** Clé AES-256 de l'Android Keystore, créée au premier besoin (jamais exportée) */
    private fun key(): SecretKey {
        val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    private fun encrypt(plain: String): String = seal(key(), plain)

    private fun decrypt(stored: String): String? = unseal(key(), stored)

    companion object {
        private const val PREFS = "mdlf_account"
        private const val KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "mdlf_account_session"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val IV_BYTES = 12
        private const val TAG_BITS = 128

        /**
         * IV (12 octets, tiré par le fournisseur) puis texte chiffré et étiquette GCM, en base64. La clé est
         * passée en paramètre : celle de l'Android Keystore dans l'app, une clé logicielle dans le test JVM
         * (src/test, AccountCryptoTest). java.util.Base64 (Android 8+, minSdk 26) plutôt qu'android.util.Base64,
         * absent des tests JVM.
         */
        internal fun seal(key: SecretKey, plain: String): String {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, key)
            val sealed = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
            return Base64.getEncoder().encodeToString(cipher.iv + sealed)
        }

        /** Texte d'origine, ou null si la valeur est trop courte ; exception si l'étiquette GCM ne correspond pas */
        internal fun unseal(key: SecretKey, stored: String): String? {
            val bytes = Base64.getDecoder().decode(stored)
            if (bytes.size <= IV_BYTES) return null
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, bytes, 0, IV_BYTES))
            return String(cipher.doFinal(bytes, IV_BYTES, bytes.size - IV_BYTES), Charsets.UTF_8)
        }

        /** SHA-256 en hexadécimal minuscule (ce que Supabase recalcule à partir du nonce brut) */
        internal fun sha256Hex(raw: String): String =
            MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }
}
