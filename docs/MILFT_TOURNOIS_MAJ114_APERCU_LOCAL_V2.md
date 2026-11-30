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
