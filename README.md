# Ink Wrapped 2026

Ink Wrapped transforme l’activité 2026 d’une adresse publique sur Ink Mainnet en une story de vingt-deux chapitres au maximum, jusqu’à la carte à partager. Un chapitre apparaît uniquement si ses données existent. Il est possible de conserver ce souvenir en NFT et de lui associer un don confirmé. La saison en cours couvre les blocs déjà disponibles. Le bouton **Demo** permet de parcourir l’expérience avec des données fictives identifiées jusque sur le PNG.

## Démarrage local

Depuis la racine du dépôt, avec Node.js 22 ou 24 et npm, installer `npm ci --prefix 2026`, lancer `npm run dev:2026`, puis ouvrir [Ink Wrapped sur cette machine](http://127.0.0.1:4176/). Le navigateur charge des modules natifs. Seules les scènes 3D sont compilées : après une modification de `2026/stage/`, lancer `npm --prefix 2026 run build`. Les scripts Next.js à la racine correspondent à l’édition 2025.

| Paramètre facultatif | Valeur par défaut | Utilisation |
| --- | --- | --- |
| `INK_RPC` | `http://127.0.0.1:8545` | Nœud Ink Mainnet de l’opérateur, interrogé par le serveur. Plusieurs adresses possibles, séparées par des virgules. En `https`, les nœuds publics de `server/nodes.mjs` prennent le relais. |
| `INK_EXPLORER_API` | `http://127.0.0.1:4194` | API d’Ink Explorer, interrogée en premier pour l’historique d’une adresse, jusqu’à 110 pages par minute sur inkexplorer.xyz. L’explorateur officiel la double. |
| `ETHEREUM_RPC` | nœud public | Nœud Ethereum des preuves de dons, doublé de la même façon. |
| `NADO_EXPLORER_API` | `http://127.0.0.1:3000` | API de Nado Explorer, pour le trading d’une adresse. |
| `WRAPPED_PORT` | `4176` | Port d’écoute sur la boucle locale. |

Le serveur sert la page à la racine et sous `/2026/`. La route `GET /api/wrapped/2026/{adresse}` renvoie un rapport JSON. Avec `Accept: application/x-ndjson`, elle envoie la progression puis le rapport ou une erreur. Le navigateur interroge le service Wrapped sur sa propre origine. Les valeurs de configuration du RPC restent côté serveur.

## Direction artistique et parcours

Le style suit le site officiel d’Ink : blanc, gris clair, lilas, violet et noir, titres en Satoshi, étiquettes en Departure Mono, encre liquide animée en direct. Chaque chapitre a son objet et son animation. Les scènes 3D partagent un seul moteur Three.js, qui réduit sa résolution si le rendu ralentit. Les onze emblèmes de profil sont rendus avec Blender par `2026/scripts/emblems.py`. Les matières sont mates. Les bruitages sont synthétisés dans le navigateur par `2026/src/sfx.js` et calés sur les animations ; le bouton du son coupe aussi la musique. La musique est originale et composée en code par `2026/scripts/music.mjs` (120 BPM, fa majeur, cloches, arpèges pincés, 3 min 12 en boucle sans couture) ; le script écrit aussi `src/beat.js`, qui cale les pulsations de la scène 3D sur la grosse caisse. La préférence de mouvement réduit désactive la lecture automatique et les bruitages de chapitre.

Le navigateur charge Satoshi depuis le serveur local quand l’opérateur y a installé le fichier Web officiel `2026/assets/fonts/Satoshi-Variable.woff2`. Le serveur utilise sinon le CDN de Fontshare. Les cartes PNG du serveur utilisent `Satoshi-Medium.otf` et `Satoshi-Bold.otf`, à placer dans le même dossier ; sans eux, elles passent en Plus Jakarta Sans. Les fichiers Satoshi sont exclus du dépôt. [Police Satoshi](https://www.fontshare.com/fonts/satoshi) · [Licence fournie par la fonderie](2026/assets/fonts/FFL.txt)

| Chapitre | Contenu |
| --- | --- |
| Opening | Première transaction de la saison. |
| Marbles | Une bille par transaction, 420 au maximum. |
| City | Une tour par jour de l’année. |
| Day | Jour le plus actif. |
| Chain | Un maillon par jour consécutif, 48 au maximum. |
| Clock | Heure la plus active, en UTC (la story le précise ; les images non). |
| Mix | Répartition des actions : swaps, GM, bridges, DeFi, mints. |
| Vinyl | Applications les plus utilisées. |
| Passport | Contrats utilisés et première visite de l’année dans les applis favorites. |
| Coins | Tokens qui ont le plus circulé. |
| Nado | Volume, exécutions et plus gros jour sur Nado. Un anneau par semaine, la meilleure en vert. |
| Book | Part des ordres maker et taker sur Nado, mois par mois. |
| Tydro | Montant déposé sur Tydro dans l’année. Un ruban par actif. |
| Tide | Solde Tydro au fil de l’année, jour le plus haut, emprunts et intérêts. |
| Gallery | Images des NFT reçus. |
| Receipt | Transactions, échecs, ETH envoyés et gas en ETH et en dollars. |
| Race | Comparaison avec 2025 sur les mêmes dates. |
| Podium | Trois applis identifiées qui touchent le plus de portefeuilles, d’après `2026/scripts/trending.mjs`. |
| Summit | Rang estimé parmi les portefeuilles actifs. |
| Persona | Profil du portefeuille. |
| Mint | Proposition de mint au profit de St. Jude. Avant l’ouverture, le bouton renvoie vers le compte X. |
| Share | Carte, partage et accès au mint. |

La story avance seule. Maintenir le doigt ou toucher pause l’arrête. Toucher le tiers gauche revient en arrière, toucher à droite avance. Le balayage, les segments et les flèches du clavier fonctionnent aussi. La musique démarre au premier geste et le choix de couper le son est mémorisé. L’exemple de démonstration ne s’ouvre qu’en local, avec `/2026/?demo=1`, pour les tests.

Le rang est une estimation, calculée par `2026/scripts/rank.mjs` sur un échantillon de 30 000 blocs de 2026 et 17 622 portefeuilles. Relancer `rank.mjs` et `trending.mjs` à la clôture de la saison. Les images de NFT passent par le serveur, qui accepte uniquement les adresses HTTPS publiques déjà présentes dans un rapport.

Nado et Tydro reprennent leur propre univers, avec leurs logos, une transition dédiée (`2026/src/veil.js`) et leur propre carte à partager. Inter, IBM Plex Mono, Newsreader et Departure Mono sont fournies sous licence OFL.

## Cartes à partager

Le même dessin vectoriel alimente le Canvas du navigateur et les PNG produits côté serveur avec resvg. Les trois formats reprennent le souvenir sélectionné, le mouvement des douze mois et le soutien confirmé. La police embarquée Plus Jakarta Sans est fournie sous licence OFL. La mention de démonstration ou de données partielles suit le rapport. Les cartes ne donnent ni période, ni heure UTC, ni provenance : elles finissent par `ink-wrapped.com`. La carte de l’année et celle du profil montrent le rang Ink (« Top 1% of Ink wallets ») ; les cartes Nado et Tydro, le rang de points s’il est dans le top 25 % (`proudRank` dans `nado.js`).

| Format | Dimensions | Composition |
| --- | --- | --- |
| Carré | 1080 × 1080 | Emblème en haut, titre et statistiques dans l’encre. |
| Paysage | 1200 × 630 | Titre et chiffres dans l’encre à gauche, emblème à droite. Image du post X. |
| Story | 1080 × 1920 | Emblème, profil, statistiques et graphique mensuel. |
| NFT | 1080 × 1080, rendu en 2160 × 2160 | Illustration du profil, titre du profil et rang, heures d’activité, les 365 jours de l’année (jour le plus actif en blanc, trait sous la plus longue série), quatre chiffres, premier mouvement, appli préférée, mois le plus actif, frais payés, badge de l’association. Pas proposé au partage. |

L’image du NFT est propre à chaque wallet. Elle garde toujours l’allure d’Ink et l’illustration du profil, quel que soit le chapitre choisi ; ce chapitre ajoute seulement une phrase sous le titre. Sans calendrier jour par jour, elle montre les douze mois ; sans heures, les applis les plus utilisées ; un wallet qui n’a rien envoyé montre ce qu’il a reçu. Les métadonnées reprennent ces chiffres en phrases et en attributs (`nftMetadata` dans `server/editions.mjs`), sans adresse.

Le lien `/s/{identifiant}` conserve le rapport public, sa période et le souvenir choisi. Le serveur vérifie la provenance du rapport avant de le sauvegarder. Il sert le grand aperçu social directement dans le HTML. L’URL de l’image change après le mint. Un PNG déjà téléchargé conserve son contenu ; le site permet de télécharger la nouvelle version. Le cache de Discord ou d’une place de marché peut conserver temporairement une image antérieure.

Chaque chapitre a un bouton de partage qui ouvre la carte correspondante. Le panneau montre le texte du post X, en propose d’autres, puis permet de poster, d’enregistrer ou de copier l’image, de copier le post ou le lien du récap, ou de partager sur Telegram et Farcaster.

Chaque partage mène à `ink-wrapped.com` (`2026/src/share.js`) :
- **Liens :** X reçoit le site comme lien du post. Le texte copié et celui du panneau de partage du téléphone finissent par l’adresse.
- **Texte du post :** le format du post 2025, qui avait bien fait minter (`postSpecs` et `postFor` dans `post.js`) : « My Ink Wrapped 2026 ✍️ », puis une ligne et un emoji par chiffre : « 🏆 Rank: Top 1% (The Trader) », « 💸 346 Transactions », « 📅 89 Active days », la série (🔥, 3 jours ou plus), Nado (📈 volume dès 1 000 $, rang s’il est dans le top 25 %) et Tydro (🌊 intérêts, rang). Puis la cause (🎗️), les tags de l’an dernier « #INK #InkWrapped #Airdrop », et « Check yours 👇 » avec le lien sur la ligne suivante. Le post reste sous 275 caractères comptés comme X (lien = 23, emoji = 2, `xLength`) : la série saute d’abord, puis Tydro, Nado et les jours actifs ; la cause, les tags et le lien restent. La phrase de la carte ne sert plus que pour un récap sans chiffres complets. X reçoit le lien dans le texte ; Telegram et Farcaster le reçoivent à part.
- **Images :** les cartes Carré et Story l’affichent en bas à gauche ; la carte Paysage l’affiche en haut, à la place de « Second edition ».
- **Téléphone ordinaire et ordinateur :** Post, Telegram et Farcaster sont de vrais liens. iOS et Android ne donnent un lien x.com à l’app X que sur un appui sur un lien suivi dans le même onglet ; une fenêtre ouverte par script reste dans le navigateur. Sur téléphone, le lien s’ouvre donc dans l’onglet ; sur ordinateur, dans un nouvel onglet.
- **Navigateur d’un wallet** (téléphone avec un wallet injecté, ou appli reconnue à son user agent : MetaMask, Coinbase Wallet, Rabby, Trust…) : un lien x.com y resterait, sans session X. Le bouton copie donc le post pendant l’appui, puis demande l’app X (`twitter://post`) ou Telegram (`tg://msg_url`). Sur Android, la demande passe par un cadre caché, pour qu’un lien inconnu ne remplace pas la page. MetaMask demande d’abord l’autorisation ; les wallets construits sur React Native transmettent le lien au téléphone. Si la page est encore à l’écran 1,6 seconde après, elle rappelle que le post est copié et propose la page x.com.
- **Copie impossible :** sans presse-papiers, le post s’affiche sélectionné pour une copie à la main.

**La cause en premier** — Depuis le 13 décembre 2026, le site met en avant la lutte contre le cancer des enfants, plus parlante que « des frais de mint » et plus facile à partager :
- **Aperçus de liens :** `og.png` et `og-donations.png` portent le bandeau vert « Fights childhood cancer · 100% of mint fees go to St. Jude », placé au-dessus du coin où X affiche le titre.
- **Cartes :** sur une carte à partager, le badge de St. Jude dit « DONATED TO FIGHT CHILDHOOD CANCER » ; sur le NFT, « FIGHTING CHILDHOOD CANCER », le même sur tous les tokens ; une autre association garde « SUPPORTS ».
- **Wallet qui a minté :** le serveur additionne ses dons depuis les événements `DonationPaid` (`givenBy` dans `server/donors.mjs`, `GET /api/donors/{adresse}`), tous récaps confondus, sur n’importe quel appareil. Son récap affiche alors la pastille verte « Fights childhood cancer » sous l’adresse dès le premier chapitre ; le chapitre du mint dit « Thank you » et « You gave 0.003 ETH to St. Jude… » ; ses cartes portent le badge, même celles d’un autre récap (révision `g` + nombre de NFT dans le lien `/s/`) ; l’aperçu du lien dit « Donated to fight childhood cancer with St. Jude ». Sans réponse du classement, rien ne change.
- **Posts :** chaque post finit par la cause (`causeLine` dans `post.js`), « 🎗️ 100% of mints go to St. Jude to fight childhood cancer », ou, pour un wallet qui a minté, « 🎗️ I donated to fight childhood cancer with St. Jude » Si le post est trop long, c'est la phrase de la carte qui saute, jamais la cause.
- **Mint et pages :** le chapitre du mint (« Mint it. Fight cancer. ») et son bouton, l’accueil et la page des dons.
- **Métadonnées des NFT :** elles ajoutent l’attribut `Cause: Childhood cancer`.

`node 2026/test-support/share-browser.mjs` (Chromium ou WebKit) vérifie les deux wallets, le téléphone ordinaire, l’ordinateur et la copie à la main. Le bouton « Share » de la page des dons suit les mêmes règles. L’encre des scènes et celle des cartes viennent du même fichier, `2026/stage/ink.js`. Les images plein cadre des cartes se régénèrent avec `2026/scripts/posters.mjs`, puis `posters.py`, et les aperçus sociaux du site avec `og.mjs`.

**Masquer l’adresse** — L’interrupteur de l’accueil, l’œil dans la story et celui du panneau de partage retirent l’adresse de l’écran, de la carte et du lien. Le lien privé enregistre une copie sans adresse, sans NFT ni heure exacte, avec des montants arrondis. Il ne peut pas servir à un mint. Des chiffres précis peuvent toujours être rapprochés des données publiques de la chaîne.

## Page des dons

`/2026/donations` affiche les annonces de dons publiées sur X, de la plus récente à la plus ancienne. Les dons sont faits à la main. Pour ajouter une annonce :

1. Lire la clé avec `node server/donations.mjs` depuis `2026/`, avec le même `WRAPPED_DATA_DIR` que le service.
2. Ouvrir une fois `/2026/donations#add=CLÉ`. Le navigateur garde la clé et affiche le formulaire.
3. Coller le lien du post, avec le montant et l’association si besoin.

Le serveur lit le post avec le service oEmbed officiel de X et refuse ceux d’un autre compte. Le compte accepté est `WRAPPED_X_HANDLE`, `Coinpetency` par défaut. Les annonces sont enregistrées dans `donations.json`, dans le répertoire persistant.

**Classement des donateurs** — La section « Top donors » montre les 10 wallets qui ont le plus donné et les 8 derniers dons. Tout vient des événements `DonationPaid` du contrat sur Ink (`server/donors.mjs`, `/api/donors`), lus depuis le bloc du déploiement (`WRAPPED_COLLECTION_BLOCK`, sinon `contracts/build/mainnet.json`, sinon une recherche sur un nœud d’archive), puis gardés dans `donors.json`. À montant égal, le premier donateur passe devant. Un nom n’apparaît que si le wallet l’a choisi lui-même dans ENS et que ce nom mène au même wallet ; il doit être écrit en lettres, chiffres et tirets simples, pour éviter les noms qui en imitent d’autres. Sinon, l’adresse est raccourcie. Le persona et le lien du récap viennent de `recapOf`.

Pour sortir du classement, la personne signe un message avec son wallet (`personal_sign`, gratuit, sans transaction). Les smart wallets répondent avec `isValidSignature` sur Ink. Une signature vaut 10 minutes et jamais après un choix plus récent pour le même wallet. On peut se retirer avant de minter. Un donateur caché devient « Anonymous », sans adresse, sans nom, sans lien, mais son don compte toujours dans les totaux. La page dit que le don reste public sur Ink, comme toute transaction. Pour retirer un nom choquant, ouvrir la page avec `#add=CLÉ` : chaque ligne reçoit un bouton « Take off the board », et le wallet ne peut pas annuler ce retrait. Pour remettre un nom : `curl -X POST http://127.0.0.1:4176/api/donors/admin -H 'content-type: application/json' -d '{"key":"CLÉ","address":"0x…","hidden":false}'` sur le serveur. Les choix sont dans `donor-visibility.json` (mode 600). Les journaux ne notent qu’un repère de wallet, jamais l’adresse. La page précise que St. Jude ne gère pas et ne cautionne pas ce classement.

## NFT et dons

Chaque NFT coûte 0,001 ETH minimum, plus le gas. La personne choisit de 1 à 300 NFT par transaction (`MAX_PER_MINT` dans le contrat, `MAX_QUANTITY` dans `server/mint.mjs` et `src/collectible-ui.js`), peut donner autant qu’elle veut et peut revenir minter le même récap. Chaque NFT coûte environ 47 300 gas : 300 NFT en font 14,4 millions, sous la limite de 16,7 millions par transaction. Au-delà de 100 NFT, le serveur fixe lui-même le gas de la transaction (estimation + 20 %, plafonnée à 16,7 millions), car un wallet ajoute jusqu’à 50 % à son estimation. Tous les NFT d’un récap montrent la même carte, donc un seul envoi sur IPFS. Pendant les fêtes 2026, 100 % des frais de mint vont à St. Jude. Le contrat [`InkDonationBridge.sol`](2026/contracts/InkDonationBridge.sol) les envoie sur Ethereum par le pont Across : le mint qui porte son solde à 0,02 ETH envoie tout, et n’importe qui peut déclencher l’envoi dès 0,01 ETH. Le relayeur Across garde 0,25 % (jusqu’à 1 % avec `flushWithFee` quand Ethereum est chargé). Relay n’est pas utilisable : sa destination est fixée par un devis hors chaîne, que le contrat ne peut pas vérifier.

**Contrat** — [`InkWrapped2026.sol`](2026/contracts/InkWrapped2026.sol) envoie chaque paiement au wallet des dons dans la transaction du mint et ne garde rien. Si le versement échoue, le mint est annulé. `totalSupply` et `raisedWei` donnent le total collecté, affiché sur la page des dons. Elle montre aussi le nombre de détenteurs (wallets qui ont au moins un NFT, comptés depuis les événements `Transfer` de la collection) et le prochain envoi : ce qu’il manque avant 0,02 ETH, et à peu près combien de mints au prix lu dans le contrat.

**Wallet des dons** — C’est le propriétaire du contrat. Pour passer à un autre wallet : `transferOwnership` depuis l’ancien, puis `acceptOwnership` depuis le nouveau. `setAttestor(0x0)` ferme le mint. Le prix et les NFT déjà créés ne peuvent pas être modifiés.

**Image** — Avant le paiement, le serveur envoie l’image et les métadonnées sur IPFS, une seule fois par récap et 600 récaps par heure au maximum. Sa signature couvre le minteur, le récap et l’identifiant IPFS. L’image porte le badge de l’association, sans l’adresse du wallet. Elle part en JPEG 2160 × 2160 (environ 400 Ko). Les métadonnées donnent `image: ipfs://…` et `image_url: https://ink-wrapped.com/ipfs/…`, servie par notre copie locale. Le NFT ne dépend donc pas du site.

**Notre nœud IPFS** — Les fichiers vont sur notre propre nœud IPFS (Kubo), installé sur le serveur par `2026/deploy/ipfs/setup.sh` (`sudo sh setup.sh`) : Kubo vérifié par son SHA-512, service `ink-wrapped-ipfs` limité à 1 Go de mémoire, API sur `127.0.0.1:5101`, port 4001 ouvert pour le réseau IPFS, profil `server` qui évite de sonder les réseaux privés. Les adresses `ipfs://` sont l’empreinte des fichiers : le contrat et les NFT ne changent pas si l’on passe d’un hébergeur IPFS à un autre. La sauvegarde de `WRAPPED_DATA_DIR` garde une copie exacte de chaque fichier (`ipfs/`) ; `setup.sh` les remet sur un nouveau nœud avec les mêmes adresses. Pinata reste possible avec `PINATA_JWT` quand `WRAPPED_IPFS_API` est vide.

**Confirmation** — La personne tape un nombre, garde le doigt sur − ou +, ou choisit 1, 5, 10 ou 25. Le panneau suit trois étapes : carte prête, wallet, Ink. Quand le mint passe, l’encre couvre l’écran, les cartes en sortent et St. Jude les tamponne (`2026/src/celebrate.js`, `2026/src/fan.js`). L’effet démarre au reçu du wallet, environ deux secondes avant le bloc, et le panneau n’affiche « Minted » que lorsque le serveur a lu les NFT dans un bloc. Une touche ou un appui le passe. Il ne joue pas avec les animations réduites, ni pour un mint ancien. La valeur en dollars vient de l’oracle de prix utilisé par Tydro ; sans lui, le site ne l’affiche pas.

**Cartes partagées** — Le badge apparaît sur les trois formats dès que le mint est dans un bloc. Si aucun nœud Ink ne répond, le lien partagé montre la carte sans badge.

| Configuration serveur | Rôle |
| --- | --- |
| `WRAPPED_DATA_DIR` | Répertoire persistant : récaps enregistrés, clé d’intégrité, annonces de dons, identifiants IPFS et copie exacte des fichiers NFT (`ipfs/`, servie à `/ipfs/{cid}`). À sauvegarder. Par défaut `2026/.wrapped-data`, exclu de Git. |
| `WRAPPED_PUBLIC_ORIGIN` | Adresse HTTPS du site, utilisée dans les liens partagés et le lien des NFT. |
| `WRAPPED_MINT_CONTRACT` | Adresse du contrat. Sans elle, le site affiche « Opening soon ». |
| `WRAPPED_COLLECTION_BLOCK`, `WRAPPED_BRIDGE_BLOCK` | Blocs du déploiement des deux contrats (`block` dans `contracts/build/mainnet.json` et `mainnet-bridge.json`). Le classement et la preuve des dons lisent à partir de là. À mettre dans la configuration de production : `release.sh` ne met pas `contracts/build` en ligne, et sans eux il faut un nœud d’archive pour retrouver ces blocs. |
| `WRAPPED_CHAIN_ID` | `57073` par défaut, `763373` pour Ink Sepolia. Utiliser un autre `WRAPPED_DATA_DIR` pour un test : le répertoire retient la collection activée. |
| `WRAPPED_MINT_ATTESTOR_KEY_FILE` | Clé qui approuve les mints. Elle ne contient pas de fonds. Sans elle, les nouveaux mints sont fermés. |
| `WRAPPED_IPFS_API` | API de notre nœud IPFS, `http://127.0.0.1:5101` en production. |
| `PINATA_JWT` | Clé Pinata, utilisée seulement sans `WRAPPED_IPFS_API`. Sans l’un ni l’autre, les nouveaux mints sont fermés. |

Pour déployer, envoyer un peu d’ETH au wallet de déploiement, lancer le relais vers le nœud IPFS du serveur (le serveur refuse les tunnels SSH : `deploy/ipfs/relay.mjs` rejoue chaque appel de l’API IPFS là-bas, par `ssh` et `curl`), puis lancer depuis `2026/contracts`. L’image et la fiche de la collection gardent aussi une copie dans `build/ipfs/`, à copier dans `WRAPPED_DATA_DIR/ipfs/` du serveur.

```bash
C=~/.config/ink-wrapped
node ../deploy/ipfs/relay.mjs &
WRAPPED_IPFS_API=http://127.0.0.1:5101 WRAPPED_DEPLOYER_FILE=$C/wallet-deploiement.txt WRAPPED_DONATION_WALLET=$(cat $C/wallet-dons.adresse) \
WRAPPED_ATTESTOR=$(cat $C/mint-attestor.adresse) node deploy.mjs sepolia   # ou mainnet
```

Sur mainnet, `deploy.mjs` vérifie d’abord l’adresse de St. Jude (nom ENS, page stjude.org, code compilé), puis publie le pont et la collection. Ensuite, depuis `2026`, `node deploy/connect-mainnet.mjs --check` relit tout sans rien changer :
- `build/mainnet.json` et `mainnet-bridge.json` ;
- sur Ink : le code des deux contrats, le pont payé, le prix, l’attestor et l’adresse IPFS de la collection ;
- la clé d’approbation ;
- les fichiers sur le nœud IPFS du serveur ;
- la configuration du serveur ;
- le mint encore fermé sur le site.

Sans `--check`, le script installe ensuite sur le serveur :
- la clé, par `ssh` et sans l’afficher, avec les droits des fichiers voisins ;
- les fichiers de la collection ;
- les quatre variables dans `/etc/ink-wrapped.env`, en gardant une copie de l’ancien fichier.

Il redémarre alors le service et attend que le mint s’ouvre et que la preuve lise les deux contrats. Sinon, il remet l’ancienne configuration. Le 13 décembre 2026, tout ce chemin a été répété sur une copie locale d’Ink, avec des clés jetables : déploiement, vérification, mint de 3 NFT, holders et preuve.

**Réseau principal (13 décembre 2026)** — déployé puis branché sur ink-wrapped.com le même jour :

| Contrat | Adresse | Bloc | Transaction |
| --- | --- | --- | --- |
| Collection `InkWrapped2026` | `0x67830E0D8810BC554C2F6C0b89B9d021F2E5ef5b` | 63658035 | `0x37fd714835a722ec57c6daa2ba37f124457d556509281e8f10631eaadd46ffcc` |
| Pont `InkDonationBridge` | `0xCe99335d1a2A5006D8e95bAF53909195F256025c` | 63658029 | `0xdb96b25d0759c7bdbfd77d8ffe0cc20b1251ac773655c52cb612581405f56968` |

Admin et déployeur : `0x32AC401d4956e65B47431029Ccf54382a90c22af`. Attestor : `0x91f31bdf8A36111cbE708bf844235b1938Ad75E0`. Fiche de la collection : `ipfs://bafkreieboglrzctpixftx4caq7tfqxthkavhwt2pvgzfhpcsx6ygkv3kse`. Le déploiement a coûté environ 0,0000024 ETH. Sur le serveur, l’ancienne configuration est gardée dans `/etc/ink-wrapped.env.20261213100743`.

## Lecture des données

Wrapped lit l’historique d’une adresse dans l’API d’Ink Explorer, le trading dans celle de Nado Explorer et les vérifications sur le nœud Ink. Ink Explorer relaie encore l’index public d’Ink pour l’historique, car le nœud local ne conserve ni les anciens reçus ni les anciens transferts. L’API Nado publique couvre les 365 derniers jours : après le 31 décembre 2026, ce chapitre demande une plage plus longue.

- **Période** — Du 1er janvier 2026 inclus au 1er janvier 2027 exclu, en UTC. Le service rapproche le dernier bloc indexé de la tête `safe` du nœud. Une fois la saison clôturée, il recherche le dernier bloc avant la borne UTC.
- **Transactions** — L’index fournit les transactions sortantes confirmées. Le calcul déduplique les hash. Les jours et les mois sont calculés en UTC. Les contrats comptés correspondent aux destinations contractuelles directes ou aux contrats créés.
- **Frais** — Les reçus disponibles permettent de calculer en wei l’exécution L2, les frais L1 et les frais opérateur applicables. Les anciens reçus peuvent être élagués sur le nœud. Les frais réels fournis par l’index sont alors utilisés quand ils sont disponibles.
- **Transferts** — Les événements ERC-20, ERC-721 et ERC-1155 sont dédupliqués par transaction et index du log. Un transfert groupé compte pour un événement. Un transfert d’une adresse à elle-même figure dans les deux sens.
- **Provenance** — Le rapport indique le bloc de référence et l’origine de chaque groupe de chiffres. Le RPC vérifie les blocs, les transactions et les événements pour lesquels il dispose de preuves. La recherche d’activité par adresse utilise l’index. Un historique vide repose sur la lecture complète des deux flux.
- **Couverture** — Chaque flux est limité à 24 pages et à un budget de 27 secondes. Le rapprochement avec le nœud porte sur un maximum de 320 transactions distinctes, en priorité les plus récentes. Le détail de provenance distingue couverture par l’index et vérification RPC. Si la pagination s’interrompt avant la fin de la saison, les compteurs observés sont signalés comme partiels.
- **Tydro** — Les dépôts et emprunts viennent des reçus que Tydro émet dans les transferts du portefeuille (`2026/server/tydro.mjs`). Les montants sont aux prix actuels de l’oracle Tydro. Les intérêts demandent un RPC qui connaît le solde au 1er janvier, sinon ils sont masqués.
- **Disponibilité** — Quand l’index public atteint sa limite de requêtes, le serveur attend la réouverture indiquée puis reprend. En cas de panne du RPC, l’index peut fournir un rapport avec la provenance correspondante. Le serveur mutualise les consultations simultanées d’une adresse et garde les rapports en mémoire. Après la minute de fraîcheur, une panne de l’index peut déclencher une copie datée de moins de 24 heures, en priorité le dernier rapport complet.

## Mise en ligne

Le site tourne sur le VPS OVH (`vps-ovh`), dans `/opt/ink-wrapped/releases/{date}`, avec le lien `current` vers la version active et le service `ink-wrapped` ([unité systemd](2026/deploy/ink-wrapped.service)). Il lit `inkexplorer.xyz`, `nadoexplorer.com` et le RPC public d’Ink. Les données persistantes sont dans `/var/lib/ink-wrapped` et l’adresse publique dans `/etc/ink-wrapped.env`. Pour revenir en arrière, faire pointer `current` vers la version précédente et redémarrer le service.

`2026/deploy/release.sh` met en ligne le dossier de travail : tests unitaires, copie de la version active sur le VPS, envoi des changements (avec le lecteur de logs), chargement du serveur, bascule de `current`, redémarrage, puis contrôle des pages, de chaque module de page, de `/api/log`, de l’état du mint et du service. Si un contrôle échoue, il remet la version précédente et la redémarre. Il ne supprime aucune ancienne version. `SKIP_TESTS=1` saute les tests.

`ink-wrapped.com` est enregistré chez Vercel, mais son DNS est chez Cloudflare (serveurs `chuck`/`olga`). Le domaine et `www` arrivent sur le serveur par le tunnel Cloudflare `ink-wrapped`, que lance le service `ink-wrapped-cf` ([unité](2026/deploy/ink-wrapped-cf.service), jeton dans `/etc/cloudflared/ink-wrapped.token`). [cloudflare-tunnel.sh](2026/deploy/cloudflare-tunnel.sh) recrée la zone, le tunnel, les routes DNS et le service avec la clé API de `~/.config/cloudflare/api-token`. Les serveurs DNS se règlent chez Vercel (`PATCH /v1/registrar/domains/ink-wrapped.com/nameservers`). L’ancien tunnel provisoire `ink-wrapped-tunnel` est désactivé. Le tunnel tourne sous un utilisateur dynamique sans droits, le jeton lui est passé en `LoadCredential`. Les données (`/var/lib/private/ink-wrapped` : clés de signature, liens partagés, dons) sont archivées chaque nuit par `ink-wrapped-backup.timer` dans `/var/backups/ink-wrapped`, une archive par jour de la semaine ([service](2026/deploy/ink-wrapped-backup.service), [minuterie](2026/deploy/ink-wrapped-backup.timer)). Le serveur renvoie `www` vers le domaine principal, interdit l’affichage du site dans un cadre et montre une vraie page aux liens cassés ([404.html](2026/404.html)).

## Journaux

Le serveur écrit une ligne JSON par événement dans `<données>/logs/AAAA-MM-JJ.jsonl` (`2026/server/log.mjs`). En production, c’est `/var/lib/ink-wrapped/logs`, lisible avec `sudo` seulement. Les fichiers sont gardés 30 jours, avec au plus 64 Mo par jour, dont 24 Mo pour les visiteurs. Les avertissements et les erreurs vont aussi dans le journal système (`journalctl -u ink-wrapped`).

- **Serveur** — Démarrage et arrêt, chaque appel d’API avec son statut et sa durée, les pages introuvables, les recaps (durée, source, pages lues), les préparations de mint et leurs refus, l’état de la clé d’attestation et de la collecte, IPFS, les nœuds qui ne répondent plus, les erreurs non rattrapées.
- **Navigateur** — `2026/src/log.js` regroupe les événements de la visite et les envoie à `/api/log` toutes les 8 secondes, tout de suite en cas d’erreur, et quand la page se ferme. On y trouve le navigateur et l’écran, le chargement du recap, les wallets trouvés, les connexions et les refus, chaque étape du mint (bouton, réseau, préparation, envoi, reçu, bloc), les annulations, l’effet de confirmation (images par seconde, raison de fin), les partages ratés et les erreurs JavaScript. Le serveur les écrit sous `client.<type>`, avec un numéro de visite.
- **Confidentialité** — Aucune adresse IP et aucune adresse de wallet n’est écrite. Un wallet devient une étiquette `w:` + 10 caractères, calculée avec un secret gardé dans `logs/.secret` : la même pour toute la saison, sans retrouver l’adresse. Les hash de transaction et les identifiants de recap restent, parce qu’ils servent à corriger.
- **Déboguer une visite** — Dans la console du navigateur, `localStorage['ink-wrapped:debug'] = '1'` (ou `?debug` dans l’adresse) affiche chaque événement. `inkWrappedLog()` renvoie ceux de la visite, avec son numéro.

`node 2026/scripts/logs.mjs` résume les dernières 24 heures : problèmes regroupés par message, parcours du mint (panneau ouvert, bouton, envoi, reçu, mint affiché, annulations, refus par étape), durées p50 et p95, erreurs HTTP par route, navigateurs et wallets. Options : `--since 2h|7d|2026-12-11`, `--kind mint.`, `--level warn`, `--session <visite>`, `--hash 0x…`, `--tail 40`, `--json`, `--dir <dossier>`. En production : `ssh vps-ovh sudo node /opt/ink-wrapped/current/2026/scripts/logs.mjs --dir /var/lib/ink-wrapped/logs`, ou sans `sudo`, depuis le journal : `journalctl -u ink-wrapped -o cat | node 2026/scripts/logs.mjs -`.

## Vérification

Lancer `npm --prefix 2026 test` pour contrôler les bornes UTC, la pagination, les reçus et les frais, les divergences entre sources, les réponses HTTP, l’annulation et le cache.

La répétition du jour d’ouverture (`node 2026/test-support/rehearsal.mjs mainnet`, ou `sepolia`) copie le vrai réseau sur cette machine, lance `deploy.mjs`, démarre le serveur avec les réglages de production, lit un vrai recap, mint depuis la page et contrôle le don. Rien ne sort de la machine.

`node 2026/test-support/network-run.mjs sepolia` (ou `mainnet`) fait exécuter le déploiement, les mints et des tentatives de triche par un vrai nœud du réseau, sans rien publier ni rien payer. Il donne aussi le vrai prix du déploiement : environ 0,0000024 ETH sur Ink le 11 décembre 2026.

`node 2026/test-support/testnet.mjs` minte pour de vrai sur Ink Sepolia, depuis la page, avec un nouveau portefeuille : signatures, transactions, refus du contrat, fichiers IPFS, passerelle publique et explorateur. Il lui faut `WRAPPED_DEPLOYER_FILE`, `WRAPPED_MINT_ATTESTOR_KEY_FILE`, `WRAPPED_IPFS_API` (le relais) et environ 0,011 ETH de test sur le wallet de déploiement ; `INK_SEPOLIA_RPC` choisit le nœud (le nœud local de cette machine, `http://127.0.0.1:8645`). Contrat de test du 13 décembre 2026, au prix de 0,001 ETH : `0x9a607eC49F32580B8CcE4956c57494ffACD8C7E5` (celui du 11 décembre : `0xc4Ff558B42c497CBd50349a7516bd87BfFF2ad9f`). Il rend les dons au wallet de déploiement, donc l’ETH de test peut resservir.

`node 2026/test-support/mint-cases.mjs` joue 35 façons dont un mint peut mal tourner, sur une chaîne locale : wallet qui refuse ou déjà occupé, mauvais réseau ou réseau inconnu, autre compte, compte changé avant l’envoi, solde trop faible, transaction qui échoue, réponse qui n’est pas un hash, serveur ou proxy en panne, mint fermé entre-temps, rechargement ou panneau fermé pendant l’attente, transaction bloquée plus de 3 minutes, double appui, saisies bizarres, onglet caché, retour arrière pendant l’effet, deux onglets, pas de WebGL, téléphone sans wallet. Chaque cas vérifie l’écran, les événements notés pour les journaux, leur arrivée au serveur sans adresse, et l’absence d’erreur dans la page. `QA_ENGINE=webkit` ou `firefox`, `QA_CASES=reverted,poor` pour quelques cas, `QA_OUTPUT=DOSSIER` pour garder le rapport et les lignes de log.

`node 2026/test-support/donors-browser.mjs` ouvre la page des dons sur une chaîne simulée et vérifie le classement : top 10, derniers dons, nom ENS, persona, lien du récap, refus dans le wallet, retrait et retour par une vraie signature, signature d’une autre clé refusée, retrait par la clé du site, choix entre deux wallets, aucune requête hors du site. `QA_ENGINE=webkit` ou `firefox`, `QA_OUTPUT=DOSSIER` pour les captures.

`FLEET_DATA=~/.cache/ink-wrapped-fleet QA_OUTPUT=DOSSIER node 2026/test-support/fleet.mjs` lance 123 testeurs simulés sur une chaîne locale. Ils couvrent 16 téléphones, 6 tablettes et 11 écrans d’ordinateur, sous Chromium, WebKit et Firefox. Chacun suit un parcours : l’histoire au doigt, au balayage ou au clavier, le mint (jusqu’à 300 NFT), le don et le classement, la page des dons, les erreurs de saisie, un lien partagé, la 3G lente, le site sans JavaScript, le zoom à 200 %, le mode sombre, six langues ou les animations réduites. Chaque testeur note le site. Le rapport (`report.json`), une planche par chapitre et la capture encadrée de chaque défaut vont dans `DOSSIER`. `FLEET_DATA` pointe vers de vrais recaps enregistrés, gardés hors du dépôt. `FLEET_ONLY` filtre les testeurs par nom, `FLEET_PARALLEL` règle le nombre de navigateurs à la fois (3 par défaut).

Sur un écran tactile, quand les segments de la barre de progression font moins de 24 px (19 chapitres sur un téléphone), toute la barre devient un seul bouton qui ouvre la liste des chapitres avec leurs titres ; à la souris, chaque segment reste cliquable. Un rechargement, ou un onglet que Safari recharge après l’avoir mis en veille, rouvre le chapitre en cours (`history.state`, propre à l’onglet). Un nom comme `vitalik.eth` reçoit un message qui demande l’adresse 0x.

Sans WebGL 2 (vieux appareils, carte graphique bloquée), la scène 3D ne démarre pas. Chaque chapitre reçoit alors un dessin plat des mêmes données, au même endroit (`src/flat.js`, chargé seulement dans ce cas) : billes, calendrier, chaîne, jetons, entonnoir Nado, rubans Tydro, podium avec les noms, sommet. L’accueil affiche une image fixe de la matière liquide (`assets/liquid.webp`).

`node 2026/test-support/mint-show.mjs DOSSIER [largeur] [hauteur] [nombre] [don]` prend en photo tout le parcours du mint sur une chaîne locale. `QA_ENGINE=webkit` ou `firefox`, `QA_REDUCED=1` et `QA_CLOSED=1` changent le moteur, les animations et l’état du panneau.

Le parcours (`node 2026/test-support/story-browser.mjs`) passe sur Chromium et WebKit, du téléphone au grand écran, avec lecture automatique, pause, erreurs et rapports partiels. Les captures et la vidéo sont dans le [dossier de la refonte](qa-2026/refonte/).

Pour compiler et tester le contrat localement, exécuter `npm ci --prefix 2026/contracts --include=dev`, puis `npm --prefix 2026/contracts run compile` et `npm --prefix 2026/contracts test`. La suite démarre sa propre chaîne Anvil. `npm --prefix 2026 run test:browser` joue un mint complet dans le navigateur sur cette chaîne.

Pour rejouer les parcours de don, installer les navigateurs Playwright de la version verrouillée (`cd 2026 && npx playwright install chromium firefox webkit`). Exécuter `npm --prefix 2026 run test:browser` ou définir `QA_ENGINE=firefox` ou `QA_ENGINE=webkit`. Le banc de test exige OpenSSL et les dépendances de test du contrat. Il instancie son propre portefeuille et conserve les transactions sur son réseau de boucle locale. [Résultats navigateur et captures](qa-2026/giving/verification.json)
