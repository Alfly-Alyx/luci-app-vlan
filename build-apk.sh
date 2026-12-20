#!/bin/sh
# build-apk.sh <version> : builds luci-app-vlan-<version>.apk (needs OpenWrt SDK tools)
set -e
V=${1:-1.0.0-r1}; S=$(cd "$(dirname "$0")" && pwd); K=${SDK:-/root/openwrt/sdk}; A=$K/staging_dir/host/bin/apk
$K/staging_dir/hostpkg/bin/po2lmo $S/i18n/fr.po $S/root/usr/lib/lua/luci/i18n/vlan.fr.lmo
W=$(mktemp -d); cp -r "$S/root" "$S/post-install" $W; cd $W; chown -R 0:0 .
find root -type d -exec chmod 755 {} +; find root -type f -exec chmod 644 {} +; chmod 755 root/usr/libexec/luci-vlan-info post-install
$A mkpkg --info "name:luci-app-vlan" --info "version:$V" --info "arch:noarch" --info "license:MIT" \
 --info "description:Create, modify and delete separate networks (VLAN) in LuCI" --info "origin:luci-app-vlan" --info "depends:luci-base" \
 --files root --script post-install:post-install --script post-upgrade:post-install --output out.apk
cp out.apk "$S/luci-app-vlan-$V.apk"
