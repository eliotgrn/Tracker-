# Vie — format des données (pour écrire directement depuis Claude)

Base Cloudflare D1 **`vie`**, liée au projet Pages sous le nom **`DB`**. Les tables sont créées
automatiquement au premier appel de l'appli.

## Tables

| Table | Rôle |
|---|---|
| `users(id, email, hash, salt, created)` | Le compte unique d'Eliot (en pratique `id = 1`). |
| `sessions(token, uid, expire)` | Sessions de connexion (cookie HttpOnly). Ne pas toucher. |
| `items(uid, col, id, data, maj, del)` | **Toutes les données**, un élément par ligne. Clé primaire `(uid, col, id)`. |

Colonnes de `items` :

- `uid` : id du compte → toujours `(SELECT id FROM users LIMIT 1)`.
- `col` : collection (`days`, `saisies`, `prevues`, `reglages`).
- `id` : identifiant de l'élément dans sa collection.
- `data` : le document en **JSON texte**.
- `maj` : heure de modification en **millisecondes** (epoch). L'appli récupère tout ce dont `maj` dépasse son curseur : il faut **toujours mettre l'heure actuelle**, et toujours plus grande que l'ancienne valeur. En SQL : `CAST(unixepoch('subsec') * 1000 AS INTEGER)`.
- `del` : `1` = supprimé (l'appli retire l'élément), `0` sinon.

Règle : **le dernier écrit gagne**. Une écriture directe en base arrive dans l'appli au prochain tour (≤ 15 s si elle est ouverte, sinon dès qu'Eliot l'ouvre). Si Eliot est en train de modifier le même élément sur son appareil, sa version locale gagne quand elle part.

Modèle d'écriture (insère ou remplace un élément) :

```sql
INSERT INTO items (uid, col, id, data, maj, del)
VALUES ((SELECT id FROM users LIMIT 1), :col, :id, :json, CAST(unixepoch('subsec')*1000 AS INTEGER), 0)
ON CONFLICT (uid, col, id) DO UPDATE SET
  data = excluded.data, del = 0, maj = MAX(excluded.maj, items.maj + 1);
```

Suppression :

```sql
UPDATE items SET del = 1, data = NULL, maj = MAX(CAST(unixepoch('subsec')*1000 AS INTEGER), maj + 1)
WHERE uid = (SELECT id FROM users LIMIT 1) AND col = :col AND id = :id;
```

**Modifier un jour existant** (`days`) : lire d'abord le document (`SELECT data FROM items WHERE col='days' AND id='2026-12-02'`), le modifier, puis réécrire **le document complet** (l'appli remplace le document entier, pas champ par champ).

## Collections

### `days` — Lifestyle, un document par jour, `id = "AAAA-MM-JJ"`

| Champ | Type | Sens |
|---|---|---|
| `date` | `"AAAA-MM-JJ"` | Même valeur que l'id. |
| `coucher`, `lever` | `"HH:MM"` ou `""` | Nuit **précédente** (coucher de la veille, lever du jour). |
| `energie` | entier 1–10 ou `null` | Énergie du jour. |
| `poids` | nombre (kg) ou `null` | Poids du matin. |
| `sport` | liste parmi `"Muscu"`, `"HCC"`, `"Tennis"`, `"PP tennis"`, `"PPRM"`, `"APSA"`, `"PPAA"`, `"Cardio long"`, `"Autre"` | Séances du jour. |
| `sportAutre` | texte | Nom du sport si `"Autre"`. |
| `renfo` | booléen | Renfo prophylactique fait. |
| `mobilite` | booléen | Routine mobilité faite. |
| `repas` | `{pdj, dej, din}` booléens | Repas « zéro transformé ». |
| `eau` | `"<2"`, `"2-3"`, `"3-4"`, `">4"` ou `null` | Litres d'eau. |
| `compl` | `{creatine, d3, omega, magnesium, vitc}` booléens | Compléments pris. |
| `cafeine` | `"non"`, `"oui"` ou `null` | Caféine ou théine après 16 h. |
| `lecture`, `lectureMin` | booléen, minutes | Lecture hier soir. |
| `lectureJour`, `lectureJourMin` | booléen, minutes | Lecture dans la journée. |
| `routines` | `{morning, night}` booléens | Morning routine ; night routine **d'hier soir**. |
| `travail` | `{staps, grun, club, comite}` heures (nombre, pas de 0,5) | Heures de travail par pôle. |
| `autres` | liste de `{label, h}` | Autres activités et leurs heures. |
| `note` | texte | Note libre. |
| `updatedAt` | ISO 8601 | Heure de la dernière modification. |

Un champ absent prend sa valeur vide ; mieux vaut écrire le document complet.

### `saisies` — Gestion financière : mouvements réels, `id` libre (unique)

| Champ | Type | Sens |
|---|---|---|
| `t` | `"vla"` (virement du Livret A vers le CCP), `"dep"`, `"parents"`, `"vir"`, `"club"`, `"indiv"`, `"bonus"` | Dépense (sort du CCP) · argent des parents (va sur le CCP) · **virement vers le Livret A** (sort du CCP, entre sur le Livret A ; bonus) · paie du club (va sur le Livret A ; c'est le plan sûr) · **indiv** (séance individuelle, va sur le Livret A ; bonus) · bonus (comité, cadeaux… va sur le Livret A). |
| `m` | nombre (€, 2 décimales), **toujours positif** | Montant. |
| `d` | `"AAAA-MM-JJ"` | Date du mouvement. |
| `at` | ms (epoch) | Heure de saisie. **Doit être postérieure à `reglages/depart.at`**, sinon la saisie n'est pas comptée. |
| `quoi` | texte (≤ 80 car.), facultatif | Libellé. |

### `prevues` — dépenses prévues (déduites toutes seules du CCP à leur date), `id` libre

| Champ | Type | Sens |
|---|---|---|
| `m` | nombre (€), positif | Montant. |
| `d` | `"AAAA-MM-JJ"` | Date prévue. |
| `l` | une lettre ou un chiffre, majuscule | Repère affiché (ex. `"A"` = Alma, `"C"` = Claude). |
| `at` | ms | Heure de création. |
| `quoi` | texte, facultatif | Libellé. |
| `serie` | texte, facultatif | Même valeur pour toutes les occurrences d'une série. |

### `reglages` — un seul document, `id = "depart"`

`{at, frm: "AAAA-MM-JJ", ccp, la, note}` : soldes de départ du CCP (`ccp`) et du Livret A (`la`) au `frm`.
Seules les `saisies` dont `at` est postérieur à `at` sont comptées. À ne changer que pour repartir de nouveaux soldes.

## Exemples SQL (les 5 actions les plus courantes)

1. **Ajouter une dépense** (12,50 € de courses aujourd'hui) :

```sql
INSERT INTO items (uid, col, id, data, maj, del) VALUES ((SELECT id FROM users LIMIT 1), 'saisies', 'cl' || CAST(unixepoch('subsec')*1000 AS INTEGER),
  json_object('t','dep','m',12.5,'d',date('now','localtime'),'at',CAST(unixepoch('subsec')*1000 AS INTEGER),'quoi','Courses'),
  CAST(unixepoch('subsec')*1000 AS INTEGER), 0);
```

2. **Enregistrer la paie du club** (517,50 € reçus le 2 décembre) :

```sql
INSERT INTO items (uid, col, id, data, maj, del) VALUES ((SELECT id FROM users LIMIT 1), 'saisies', 'cl' || CAST(unixepoch('subsec')*1000 AS INTEGER),
  json_object('t','club','m',517.5,'d','2026-12-02','at',CAST(unixepoch('subsec')*1000 AS INTEGER),'quoi','Paie de novembre'),
  CAST(unixepoch('subsec')*1000 AS INTEGER), 0);
```

3. **Ajouter une dépense prévue** (abonnement de 9,99 € le 15 janvier, repère N) :

```sql
INSERT INTO items (uid, col, id, data, maj, del) VALUES ((SELECT id FROM users LIMIT 1), 'prevues', 'cl' || CAST(unixepoch('subsec')*1000 AS INTEGER),
  json_object('m',9.99,'d','2027-01-15','l','N','at',CAST(unixepoch('subsec')*1000 AS INTEGER),'quoi','Abonnement'),
  CAST(unixepoch('subsec')*1000 AS INTEGER), 0);
```

4. **Noter une séance de sport et le sommeil d'un jour** (lire le jour, le compléter, le réécrire en entier). Si le jour n'existe pas encore :

```sql
INSERT INTO items (uid, col, id, data, maj, del) VALUES ((SELECT id FROM users LIMIT 1), 'days', '2026-12-02',
  json_object('date','2026-12-02','coucher','23:30','lever','07:15','energie',7,'poids',NULL,
    'sport',json_array('Muscu'),'sportAutre','','renfo',json('false'),'mobilite',json('true'),
    'repas',json_object('pdj',json('true'),'dej',json('true'),'din',json('false')),'eau','2-3',
    'compl',json_object('creatine',json('true'),'d3',json('true'),'omega',json('false'),'magnesium',json('false'),'vitc',json('false')),
    'cafeine','non','lecture',json('false'),'lectureMin',NULL,'lectureJour',json('false'),'lectureJourMin',NULL,
    'routines',json_object('morning',json('true'),'night',json('false')),
    'travail',json_object('staps',2,'grun',1.5),'autres',json_array(),'note','',
    'updatedAt',strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CAST(unixepoch('subsec')*1000 AS INTEGER), 0)
ON CONFLICT (uid, col, id) DO UPDATE SET data = excluded.data, del = 0, maj = MAX(excluded.maj, items.maj + 1);
```

S'il existe déjà, modifier seulement des champs avec `json_set` :

```sql
UPDATE items SET
  data = json_set(data, '$.sport', json_array('Muscu','Tennis'), '$.travail.grun', 3, '$.updatedAt', strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  maj = MAX(CAST(unixepoch('subsec')*1000 AS INTEGER), maj + 1)
WHERE uid = (SELECT id FROM users LIMIT 1) AND col = 'days' AND id = '2026-12-02';
```

5. **Effacer une saisie** (par son id) :

```sql
UPDATE items SET del = 1, data = NULL, maj = MAX(CAST(unixepoch('subsec')*1000 AS INTEGER), maj + 1)
WHERE uid = (SELECT id FROM users LIMIT 1) AND col = 'saisies' AND id = 'cl1796000000000';
```

Lire les dernières saisies :

```sql
SELECT id, data, maj FROM items WHERE col = 'saisies' AND del = 0 ORDER BY maj DESC LIMIT 20;
```


## Plan d'argent (depuis le 2/12/2026)

- **Plan sûr** = Livret A sans les bonus + paies du club encore à venir avant le 1er juillet (400 € vers le 2 de chaque mois). Au 2/12 : 1 350 + 6 × 400 = **3 750 €**.
- **Bonus** = saisies `vir` + `indiv` + `bonus` postérieures à `reglages/depart.at`. **Projection** = plan sûr + bonus. **Objectif** : 5 000 € sur le Livret A au 1er juillet (manque affiché, et l'équivalent en heures d'indiv à 15 €).
- Les 50 € des parents par semaine ne sont pas dans le plan : ce qui reste en fin de semaine se saisit en `vir`.
- Une paie du club saisie (`club`) couvre la paie prévue la plus ancienne non reçue, quel que soit le montant.

Exemples SQL :

```sql
-- Eliot décale 22 € du CCP vers le Livret A (fin de semaine)
INSERT INTO items (uid, col, id, data, maj, del) VALUES ((SELECT id FROM users LIMIT 1), 'saisies', 'cl' || CAST(unixepoch('subsec')*1000 AS INTEGER),
  json_object('t','vir','m',22,'d',date('now','localtime'),'at',CAST(unixepoch('subsec')*1000 AS INTEGER),'quoi','Reste de la semaine'),
  CAST(unixepoch('subsec')*1000 AS INTEGER), 0);

-- 2 h d'indiv à 15 € = 30 €
INSERT INTO items (uid, col, id, data, maj, del) VALUES ((SELECT id FROM users LIMIT 1), 'saisies', 'cl' || CAST(unixepoch('subsec')*1000 AS INTEGER),
  json_object('t','indiv','m',30,'d',date('now','localtime'),'at',CAST(unixepoch('subsec')*1000 AS INTEGER),'quoi','Indiv 2 h'),
  CAST(unixepoch('subsec')*1000 AS INTEGER), 0);
```
