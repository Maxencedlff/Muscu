package com.mdlf.training

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import javax.crypto.AEADBadTagException
import javax.crypto.KeyGenerator

/**
 * Tests JVM d'AccountPlugin (sans appareil, `./gradlew testDebugUnitTest`, lancé par android.yml) :
 * - nonce haché comme iOS et comme Supabase le recalcule (SHA-256, hexadécimal minuscule) ;
 * - chiffrement de la session : aller-retour, IV neuf à chaque écriture, valeur altérée ou autre clé refusées.
 * La clé de l'Android Keystore elle-même n'existe pas hors d'un appareil : ici, une clé AES logicielle de même
 * taille, avec exactement le même code de chiffrement (seal / unseal).
 */
class AccountCryptoTest {
    private fun aesKey() = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()

    @Test
    fun sha256HexMatchesKnownVectors() {
        assertEquals("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", AccountPlugin.sha256Hex(""))
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", AccountPlugin.sha256Hex("abc"))
        // UTF-8, comme Data(raw.utf8) côté Swift
        assertEquals(64, AccountPlugin.sha256Hex("nonce-é").length)
    }

    @Test
    fun sessionRoundTrip() {
        val key = aesKey()
        val session = """{"access_token":"faux.jeton.test","refresh_token":"faux","user":{"id":"00000000-0000-0000-0000-000000000001"}}"""
        val a = AccountPlugin.seal(key, session)
        val b = AccountPlugin.seal(key, session)
        assertNotEquals("IV neuf à chaque écriture", a, b)
        assertEquals(session, AccountPlugin.unseal(key, a))
        assertEquals(session, AccountPlugin.unseal(key, b))
        assertEquals("", AccountPlugin.unseal(key, AccountPlugin.seal(key, "")))
    }

    @Test
    fun tamperedOrForeignValueIsRefused() {
        val key = aesKey()
        val sealed = java.util.Base64.getDecoder().decode(AccountPlugin.seal(key, "session"))
        sealed[sealed.size - 1] = (sealed[sealed.size - 1].toInt() xor 1).toByte()
        val tampered = java.util.Base64.getEncoder().encodeToString(sealed)
        assertThrows(AEADBadTagException::class.java) { AccountPlugin.unseal(key, tampered) }
        assertThrows(AEADBadTagException::class.java) { AccountPlugin.unseal(aesKey(), AccountPlugin.seal(key, "session")) }
        assertNull("trop court", AccountPlugin.unseal(key, java.util.Base64.getEncoder().encodeToString(ByteArray(12))))
    }
}
