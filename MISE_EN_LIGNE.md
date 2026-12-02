# Vie — mettre la synchro en ligne (depuis l'iPad)

La synchro a besoin d'un serveur : l'appli passe de GitHub Pages à **Cloudflare Pages** (même dépôt GitHub `Tracker-`).
La base de données **`vie`** est créée par Claude.

## 1. Créer le site sur Cloudflare (une seule fois)
1. Cloudflare › **Workers & Pages** › **Create** › onglet **Pages** › **Connect to Git**.
2. Choisis le dépôt **Tracker-** › **Begin setup**.
3. Framework : **None**. Build command : **vide**. Build output directory : **/**. › **Save and Deploy**.

## 2. Relier la base de données
1. Dans le projet : **Settings** › **Bindings** › **Add** › **D1 database**.
2. Variable name : **DB** · D1 database : **vie** › **Save**.
3. Onglet **Deployments** › sur le dernier déploiement, **⋯** › **Retry deployment** (pour que la base soit prise en compte).

L'appli est alors à l'adresse `https://<nom-du-projet>.pages.dev` (un domaine à toi peut s'ajouter dans **Custom domains**).

## 3. Récupérer tes données actuelles (une seule fois)
Chaque adresse a sa propre mémoire sur l'iPhone : la nouvelle adresse démarre vide.
1. Ouvre l'**ancienne** appli (GitHub Pages) › accueil › **Sauvegarder** (garde le fichier dans Fichiers).
2. Ouvre la **nouvelle** adresse dans Safari › **Restaurer** › choisis ce fichier.
3. Toujours sur la nouvelle adresse : **Créer mon compte** (e-mail + mot de passe). Tout part sur le compte.
4. Ajoute la nouvelle adresse à l'écran d'accueil (Partager › Sur l'écran d'accueil) et supprime l'ancienne icône.
5. Sur l'iPad : ouvre la nouvelle adresse › **Me connecter**. Tout arrive.

## Ensuite
- Tout se synchronise seul : toutes les 15 s quand l'appli est ouverte, et dès que tu la rouvres.
- Sans réseau, tout reste sur l'appareil et part au retour du réseau.
- Tu peux dire à Claude « j'ai dépensé 12 € de courses » : il l'écrit dans la base, l'appli l'affiche au prochain tour.
- Un seul compte possible (le tien).
