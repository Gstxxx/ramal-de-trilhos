# Créditos dos sons

Todos os sons desta pasta são gravações reais de licença livre, sem exigência de
atribuição (CC0 ou domínio público). Nenhum precisou de login para baixar. Os
arquivos originais foram cortados, normalizados e convertidos para MP3 mono (48 a
56 kbps, 44,1 kHz) com ffmpeg. O jogo os carrega via Web Audio e, se algum
falhar, usa o som sintetizado equivalente (`SFX` em `index.html`).

| Arquivo | Uso no jogo | Original | Autor | Fonte | Licença |
|---|---|---|---|---|---|
| `lay1.mp3` | assentar trilho | `impactMetal_medium_000.ogg` | Kenney | [Impact Sounds](https://kenney.nl/assets/impact-sounds) | CC0 1.0 |
| `lay2.mp3` | assentar trilho (variação) | `impactMetal_medium_001.ogg` | Kenney | [Impact Sounds](https://kenney.nl/assets/impact-sounds) | CC0 1.0 |
| `bad.mp3` | trecho errado (batida seca) | `impactPlate_heavy_000.ogg` | Kenney | [Impact Sounds](https://kenney.nl/assets/impact-sounds) | CC0 1.0 |
| `life.mp3` | perder uma vida | `impactGlass_medium_000.ogg` | Kenney | [Impact Sounds](https://kenney.nl/assets/impact-sounds) | CC0 1.0 |
| `derail.mp3` | derrota (descarrilou / tempo) | mixagem de `impactMetal_heavy_001`, `impactPlate_heavy_001`, `impactMetal_heavy_000` e `impactPlate_medium_000` | Kenney | [Impact Sounds](https://kenney.nl/assets/impact-sounds) | CC0 1.0 |
| `mark.mp3` | marcar ✕ e cliques de botão | `click_001.ogg` | Kenney | [Interface Sounds](https://kenney.nl/assets/interface-sounds) | CC0 1.0 |
| `tick.mp3` | últimos 10 s do relógio | `tick_001.ogg` | Kenney | [Interface Sounds](https://kenney.nl/assets/interface-sounds) | CC0 1.0 |
| `whistle.mp3` | apito na chegada ao túnel (vitória) | `steamwhistle_0.wav` | bart | [OpenGameArt: Steam whistle](https://opengameart.org/node/5258) | CC0 1.0 |
| `toot.mp3` | apito curto na partida | `Parovoz sound.ogg` (0,04 s a 0,66 s) | Alex Alex Lep | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Parovoz_sound.ogg) | Domínio público |
| `chug.mp3` | trem andando (loop) | `Steam engine.ogg` (31,92 s a 35,675 s) | aradlaw (via PDSounds) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Steam_engine.ogg) | Domínio público |

## O loop do chug

`chug.mp3` tem 16 batidas regulares (uma a cada ~0,2347 s) num trecho de 3,755 s.
O fim do loop é cruzado (25 ms) com o som que vinha antes do começo, para a emenda
não estalar. O arquivo leva 60 ms do fim do loop antes do começo e 60 ms do começo
depois do fim, e o jogo toca o intervalo `[0,06 s, 0,06 s + 3,755 s]` com
`loopStart`/`loopEnd`. Assim o atraso que o codificador MP3 põe no início não quebra
o loop. A velocidade de reprodução acompanha a do trem, e a fumaça sai uma baforada
por batida.

Kenney pede crédito como gentileza, não como obrigação: obrigado, Kenney.nl.
