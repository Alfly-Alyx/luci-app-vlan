# luci-app-vlan

[Français](#français) · [English](#english)

## Français

Page LuCI pour **créer, modifier et supprimer des réseaux séparés (VLAN)** sans
jargon : **Réseau → Réseaux séparés (VLAN)**. Pour OpenWrt 25.12 (`apk`).

Exemple : un réseau « Invités » avec Internet, mais qui ne voit pas les
appareils du réseau principal.

- On donne un nom, on coche des prises ou on choisit un nom de Wi-Fi, et c'est
  tout : le numéro et l'adresse sont proposés.
- Options : accès à Internet, au réseau principal, aux réglages du routeur.
- Réglages avancés : numéro de VLAN, adresse, et prises partagées (étiquetées,
  802.1Q) vers un switch qui gère les VLAN.

**Sécurité**

- Chaque réseau a son propre pont (`br-vlanN`). Le réseau principal ne change
  pas, il prête seulement des prises.
- La prise qui mène à la box ne peut pas être prise par erreur.
- Si le routeur ne répond plus après un changement, LuCI revient seul aux
  réglages d'avant.
- Supprimer un réseau rend ses prises au réseau principal.

**Installation :**

```sh
apk add --allow-untrusted /tmp/luci-app-vlan-1.0.0-r1.apk
```

**Installation avec mises à jour dans LuCI** (Système > Logiciels) :

```sh
R=https://github.com/Alfly-Alyx/luci-app-vlan
wget -O /etc/apk/keys/alfly-alyx.pem \
  https://raw.githubusercontent.com/Alfly-Alyx/luci-app-vlan/main/alfly-alyx.pem
echo "$R/releases/latest/download/packages.adb" \
  >> /etc/apk/repositories.d/customfeeds.list
apk update
apk add luci-app-vlan
```

**Limites :** routeurs dont les prises sont des interfaces séparées (DSA :
`lan1`, `lan2`...) réunies dans un pont ; adresses IPv4 en `/24`.

**État des essais :** sur un Banana Pi BPI-R3 (OpenWrt 25.12.6), création d'un
réseau avec prise et Wi-Fi, adresse reçue, accès à Internet, réseau principal et
LuCI bloqués, puis suppression, vérifiés avec un appareil simulé. Les prises
partagées vers un switch VLAN ne sont pas encore essayées.

## English

LuCI page to **create, modify and delete separate networks (VLANs)** in plain
words: **Network → Separate networks (VLAN)**. For OpenWrt 25.12 (`apk`). The
page follows the LuCI language (English, French).

Example: a "Guests" network with Internet access that cannot see the devices of
the main network.

- Give a name, tick sockets or choose a Wi-Fi name, and that is it: the number
  and the address are suggested.
- Options: access to the Internet, the main network, the router settings.
- Advanced settings: VLAN number, address, and shared sockets (tagged, 802.1Q)
  towards a switch that handles VLANs.

**Safety**

- Each network has its own bridge (`br-vlanN`). The main network does not
  change, it only lends sockets.
- The socket that leads to the main router cannot be taken by mistake.
- If the router can no longer be reached after a change, LuCI goes back to the
  previous settings by itself.
- Deleting a network gives its sockets back to the main network.

**Install:** `apk add --allow-untrusted /tmp/luci-app-vlan-1.0.0-r1.apk`

**Install with updates shown in LuCI** (System > Software): run the block above
under "Installation avec mises à jour dans LuCI".

**Limits:** routers whose sockets are separate interfaces (DSA: `lan1`,
`lan2`...) joined in a bridge; IPv4 addresses in `/24`.

**Test status:** on a Banana Pi BPI-R3 (OpenWrt 25.12.6), creating a network
with a socket and Wi-Fi, getting an address, Internet access, main network and
LuCI blocked, then deletion, are verified with a simulated device. Shared
sockets towards a VLAN switch have not been tried yet.

## Build

`sh build-apk.sh 1.0.0-r1` (needs the host tools of an OpenWrt 25.12 SDK, path
in `SDK`).

## Licence

MIT
