# Brani di sottofondo

Metti qui i file audio (mp3/ogg/wav, es. generati con Suno) ed elencali in `playlist.json`:

```json
{ "tracks": [
  { "file": "studio-01.mp3", "title": "Studio in Do" },
  { "file": "arpeggi.mp3",   "title": "Arpeggi lenti" }
] }
```

Il pulsante 🎵 nella barra in alto li suona in loop, uno dopo l'altro. Se la lista è vuota (o la pagina
è aperta da `file://`), il gioco usa un sottofondo generato in WebAudio come segnaposto.
I file audio sono ignorati da git (`.gitignore`), solo `playlist.json` è versionato.
