# Mani 3D (prova `mani3d.html`)

## Modelli

`left.glb` e `right.glb` sono i modelli **generic-hand** del progetto
[WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles) (gruppo Immersive Web del W3C),
copiati senza modifiche dal pacchetto npm `@webxr-input-profiles/assets@1.0.20`
(`dist/profiles/generic-hand/left.glb` e `right.glb`).

- Licenza: **MIT**, Copyright (c) 2019 Amazon. Testo completo in `LICENSE-webxr-input-profiles.md`
  (il `LICENSE.md` del pacchetto). Il README del pacchetto dice: «Assets are available under MIT license in .glTF,
  or .glb formats». L'avviso sui marchi riguarda solo i controller dei produttori, non le mani generiche.
- Pagina npm: https://www.npmjs.com/package/@webxr-input-profiles/assets
- SHA-256: `left.glb` bc67783144944ea1cda54d9247885825ea5fb9d4651469fe7d00be517a5c2b87,
  `right.glb` 291790c14f7f88a7f9bd35330c47392ed8e8d395ae6728f4bb7089f1bc1f2b96.

Struttura: una mesh con pelle (1360 vertici, 2314 triangoli) e 25 ossa con i nomi delle articolazioni WebXR
(`wrist`, `thumb-metacarpal` … `pinky-finger-tip`), tutte figlie dirette dell'armatura (pose in spazio mano, come le
fornisce WebXR). Unità: metri, mano di adulto (circa 18 cm dal polso alla punta del medio).

Modifiche fatte **solo in memoria**, al caricamento (`js/mani3d/`): due passate di suddivisione di Loop
(`subdivide.js`, profilo morbido), scala 0,9, materiale color pelle con colore e opacità del dito attivo nello
shader, bordo luminoso morbido, unghie stilizzate (calotte appoggiate punto per punto sulla pelle dell'ultima
falange, figlie dell'osso) e avambracci che sfumano nel buio (tubo ellittico ricavato dalla sezione del polso,
che nel modello è chiuso da un tappo piatto). Corporatura: la pelle si sposta lungo la normale nello shader con un
peso per zona (dorso e polso molto, dita poco), le ossa restano quelle del modello. Peli: 12 gusci di una copia
meno suddivisa della mano, solo su dorso, polso e falangi prossimali (`js/mani3d/body.js`).

## Toni della pelle

I sei toni umani (`js/mani3d/settings.js`, «Tono 1»…«Tono 6») sono i campioni 2, 4, 5, 6, 8 e 10 della
[Monk Skin Tone Scale](https://skintone.google) (Ellis Monk e Google, licenza CC BY 4.0): #f3e7db, #eadaba,
#d7bd96, #a07e56, #604134, #292420. Più due colori non umani (grigio pietra, lilla).

## Perché questi

Cercavo mani articolate con licenza libera, leggere e senza dettagli che facciano effetto «uncanny» (unghie, pori).
Le generic-hand sono stilizzate, hanno un'armatura standard e documentata (asse X = flessione, -Z lungo l'osso,
+Y sul dorso) e sono MIT. Le alternative viste: le mani dei campioni di three.js puntano a questi stessi file su CDN;
le mani di Oculus/Ultraleap hanno licenze proprietarie; i modelli di MakeHuman richiedono di estrarre la mano da un
corpo intero.

## Altre librerie della pagina

- three.js r187 (MIT), in `vendor/three/` (vedi il README lì).
- Pianoforte: Salamander Grand Piano (CC BY 3.0), gli stessi campioni di Suona in `samples/`.
