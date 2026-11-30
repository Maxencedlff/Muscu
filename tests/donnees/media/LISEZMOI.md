# Vidéo et vocal factices des tests (tests/test_bilans_media.py)

Mire de test et son pur, rien de personnel ; le lieu (Paris, place factice) est dans les métadonnées pour vérifier qu'il
est effacé avant l'envoi. Refaits ainsi :

```
ffmpeg -f lavfi -i testsrc=duration=2:size=320x180:rate=15 -f lavfi -i sine=frequency=440:duration=2 -c:v libx264 -pix_fmt yuv420p \
  -c:a aac -b:a 64k -metadata "com.apple.quicktime.location.ISO6709=+48.8566+002.3522/" -metadata "com.apple.quicktime.make=Apple" \
  -movflags +faststart+use_metadata_tags bilan-video.mp4
ffmpeg -f lavfi -i sine=frequency=330:duration=3 -c:a aac -b:a 48k -ar 22050 -ac 1 \
  -metadata "com.apple.quicktime.location.ISO6709=+48.8566+002.3522/" -movflags +use_metadata_tags bilan-vocal.m4a
```
