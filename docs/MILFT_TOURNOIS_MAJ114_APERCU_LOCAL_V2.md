# MILFT Tournois V2 — MAJ114 — Lancement local du prototype multi-match

Le PC peut lancer l'interface d'essai en dehors de Playwright. Le serveur réutilise le même module Firebase factice et les mêmes routes que le test navigateur. Auth, Realtime Database et le serveur de l'interface écoutent sur la boucle locale. Les sessions sont anonymes et les matchs sont fictifs.

Depuis la racine du dépôt, avec Node.js 22 et Java 21 :

```sh
npm install --no-save --no-package-lock firebase-tools@14.17.0 firebase@12.6.0 esbuild@0.25.12
npx firebase --config firebase.v2.multimatch.emulator.json --project demo-milft-v2-94 emulators:exec --only auth,database "node v2/start-multimatch-preview.cjs"
```

Ouvrir l'adresse affichée, normalement http://127.0.0.1:8048/v2/mobile-multimatch-emulator.html. Deux profils Chrome séparés ou une session normale et une session privée permettent de créer deux identités émulées sur le PC. Arrêter la commande avec Ctrl+C après l'essai.

Pour le Samsung, il reste à préparer le transport HTTPS vers les émulateurs, puis à vérifier les accès et la communication avec le PC. La connexion de deux vrais comptes Google constitue une recette distincte. L'intégration multi-match dans l'application complète reste à faire.

## MAJ115 — Transport HTTPS sur le PC

Installer également `ws@8.18.3` avec les autres dépendances npm et fournir un certificat et une clé PEM dont le certificat couvre 127.0.0.1. Dans la commande précédente, remplacer la commande Node par :

```sh
node v2/start-multimatch-preview.cjs --https certificat.pem cle.pem
```

L’interface est servie par défaut sur https://127.0.0.1:8048/v2/mobile-multimatch-emulator.html. Le navigateur envoie ses requêtes Auth et ses connexions WebSocket à cette même adresse. L’émulateur Auth et l’émulateur Database conservent leurs ports locaux et le relais limite les routes aux besoins de l’essai fictif.

Le test automatisé utilise une clé temporaire et un certificat autosigné accepté dans ses navigateurs isolés. Pour l’essai Samsung, il reste à établir la confiance du certificat et à vérifier le transport sur le réseau du club. La MAJ115 écoute uniquement sur 127.0.0.1.

## MAJ116 — Mode réseau privé préparé

Pour un essai du transport sur le réseau du club, le PC et le Samsung doivent être sur le même réseau privé et utiliser des adresses IPv4 privées distinctes. Le certificat présenté par le PC doit couvrir son adresse IPv4 dans les SAN et être approuvé par les deux appareils. Le pare-feu Windows doit autoriser le port TCP 8048 sur le réseau privé depuis l’adresse du Samsung. Le certificat local de CI ne convient pas à cet essai.

Au moment de la recette, indiquer les deux adresses dans la commande Node lancée par `emulators:exec` :

```sh
node v2/start-multimatch-preview.cjs --lan certificat.pem cle.pem IP_PC IP_SAMSUNG
```

Ouvrir la même adresse HTTPS affichée sur les deux appareils. Le serveur écoute sur l’adresse du PC et filtre l’adresse source avant de servir la page, Auth ou WebSocket. Auth et Database Emulator restent sur 127.0.0.1. Arrêter la commande après l’essai. L’activation sur le réseau du club et la confiance du certificat restent à vérifier sur place.
