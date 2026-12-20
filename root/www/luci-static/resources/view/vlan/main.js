'use strict';
'require view';
'require fs';
'require ui';
'require uci';

/* Every VLAN is a bridge of its own (br-vlanN). The main network is only
   touched to lend it sockets, so a mistake here cannot lock anybody out of
   the main network. All sections are named vlanN or vlanN_xxx. */

var info = {};
var RADIO = { '2g': _('2.4 GHz'), '5g': _('5 GHz'), '6g': _('6 GHz') };

function list(v) { return Array.isArray(v) ? v.slice() : (v ? String(v).split(/\s+/) : []); }
function byPort(a, b) { return a.localeCompare(b, 'en', { numeric: true }); }
function net24(ip) { return String(ip || '').split('.').slice(0, 3).join('.'); }

function mainBridge() {
  return uci.sections('network', 'device').filter(function(s) { return s.name == info.bridge; })[0];
}
function mainZone() {
  return uci.sections('firewall', 'zone').filter(function(z) {
    return list(z.network).indexOf('lan') >= 0;
  })[0];
}
/* Does the Internet come through the main network (router behind a box)? */
function behindBox() { return uci.get('network', 'lan', 'proto') == 'dhcp' || !!uci.get('network', 'lan', 'gateway'); }

function put(conf, type, sid, opts) {
  var old = uci.get(conf, sid), k;
  if (!old) uci.add(conf, type, sid);
  else for (k in old)
    if (k.charAt(0) != '.' && !(k in opts)) uci.unset(conf, sid, k);
  for (k in opts) uci.set(conf, sid, k, opts[k]);
}
function drop(conf, sid) { if (uci.get(conf, sid)) uci.remove(conf, sid); }

function read() {
  return uci.sections('network', 'interface').filter(function(s) {
    return /^vlan\d+$/.test(s['.name']);
  }).map(function(s) {
    var n = +s['.name'].substr(4), own = [], shared = [];
    list(uci.get('network', 'vlan' + n + '_dev', 'ports')).forEach(function(p) {
      var m = p.match(/^(.+)\.\d+$/);
      if (m) shared.push(m[1]); else own.push(p);
    });
    var w = uci.sections('wireless', 'wifi-iface').filter(function(i) { return i.network == 'vlan' + n; });
    return {
      id: n, name: s.label || 'VLAN ' + n, ip: s.ipaddr, own: own, shared: shared,
      radios: w.map(function(i) { return i.device; }),
      ssid: w.length ? w[0].ssid : '', key: w.length ? (w[0].key || '') : '',
      internet: !!uci.get('firewall', 'vlan' + n + '_out0'),
      main: s.main_access == '1',
      admin: uci.get('firewall', 'vlan' + n, 'input') == 'ACCEPT'
    };
  }).sort(function(a, b) { return a.id - b.id; });
}

/* Remove everything that belongs to VLAN n, give its sockets back. */
function erase(n, keep) {
  var re = new RegExp('^vlan' + n + '(_|$)'), br = mainBridge();
  keep = keep || {};
  if (br && !keep.ports) {
    var back = list(uci.get('network', 'vlan' + n + '_dev', 'ports')).filter(function(p) { return p.indexOf('.') < 0; });
    if (back.length) uci.set('network', br['.name'], 'ports',
      list(br.ports).concat(back).filter(function(p, i, a) { return a.indexOf(p) == i; }).sort(byPort));
  }
  [ 'network', 'wireless', 'dhcp', 'firewall' ].forEach(function(conf) {
    uci.sections(conf).map(function(s) { return s['.name']; }).forEach(function(sid) {
      if (re.test(sid) && !(keep[conf] || {})[sid]) drop(conf, sid);
    });
  });
}

function write(v) {
  var id = 'vlan' + v.id, br = mainBridge(), keep = { ports: true }, zone = mainZone();
  var box = behindBox(), lan = zone ? zone.name : 'lan', outs = [];
  function sec(conf, type, sid, opts) {
    (keep[conf] = keep[conf] || {})[sid] = true;
    put(conf, type, sid, opts);
  }
  /* sockets: leave the main bridge, or go back to it */
  var before = list(uci.get('network', id + '_dev', 'ports')).filter(function(p) { return p.indexOf('.') < 0; });
  if (br) uci.set('network', br['.name'], 'ports', list(br.ports).concat(before)
    .filter(function(p, i, a) { return a.indexOf(p) == i && v.own.indexOf(p) < 0; }).sort(byPort));

  sec('network', 'device', id + '_dev', {
    name: 'br-' + id, type: 'bridge', bridge_empty: '1',
    ports: v.own.concat(v.shared.map(function(p) { return p + '.' + v.id; }))
  });
  sec('network', 'interface', id, {
    label: v.name, proto: 'static', device: 'br-' + id, ipaddr: v.ip, netmask: '255.255.255.0',
    main_access: v.main ? '1' : '0'
  });
  sec('dhcp', 'dhcp', id, { 'interface': id, start: '100', limit: '150', leasetime: '12h' });

  if (v.ssid) v.radios.forEach(function(r) {
    var o = { device: r, mode: 'ap', network: id, ssid: v.ssid, encryption: v.key ? 'psk2' : 'none' };
    if (v.key) o.key = v.key;
    sec('wireless', 'wifi-iface', id + '_' + r, o);
  });

  sec('firewall', 'zone', id, {
    name: id, network: [ id ], input: v.admin ? 'ACCEPT' : 'REJECT', output: 'ACCEPT', forward: 'REJECT'
  });
  if (!v.admin) {
    sec('firewall', 'rule', id + '_dhcp', { name: id + ' DHCP', src: id, proto: 'udp', dest_port: '67', family: 'ipv4', target: 'ACCEPT' });
    sec('firewall', 'rule', id + '_dns', { name: id + ' DNS', src: id, proto: [ 'tcp', 'udp' ], dest_port: '53', target: 'ACCEPT' });
  }
  if (v.internet) {
    if (box) outs.push(lan);
    uci.sections('firewall', 'forwarding').forEach(function(f) {
      if (f.src == lan && outs.indexOf(f.dest) < 0 && !/^vlan\d+$/.test(f.dest)) outs.push(f.dest);
    });
    outs.forEach(function(d, i) { sec('firewall', 'forwarding', id + '_out' + i, { src: id, dest: d }); });
    if (box && zone && zone.masq != '1') uci.set('firewall', zone['.name'], 'masq', '1');
  }
  var open = v.internet && box; /* the main network is already reachable */
  if (v.main && !open)
    sec('firewall', 'rule', id + '_main', { name: id + ' main network', src: id, dest: lan, dest_ip: info.subnet, proto: 'all', target: 'ACCEPT' });
  else if (!v.main && open)
    sec('firewall', 'rule', id + '_main', { name: id + ' main network', src: id, dest: lan, dest_ip: info.subnet, proto: 'all', target: 'REJECT' });
  erase(v.id, keep);
}

/* Returns an error text, or nothing when the VLAN can be created. */
function check(v, old) {
  var all = read().filter(function(x) { return !old || x.id != old.id; });
  if (!v.name.trim()) return _('Give it a name.');
  if (!(v.id >= 2 && v.id <= 4094 && v.id == Math.floor(v.id))) return _('The number must be between 2 and 4094.');
  if (all.some(function(x) { return x.id == v.id; }) ||
      (uci.get('network', 'vlan' + v.id) && (!old || old.id != v.id))) return _('This number is already used.');
  if (!/^(10|192\.168|172\.(1[6-9]|2\d|3[01]))(\.\d{1,3}){1,3}$/.test(v.ip) ||
      v.ip.split('.').length != 4 || v.ip.split('.').some(function(o) { return +o > 255; }) ||
      +v.ip.split('.')[3] < 1 || +v.ip.split('.')[3] > 99)
    return _('The address must look like 192.168.20.1.');
  var used = uci.sections('network', 'interface').filter(function(s) { return !old || s['.name'] != 'vlan' + old.id; })
    .reduce(function(a, s) { return a.concat(list(s.ipaddr).map(net24)); }, [ net24(info.subnet) ]);
  if (used.indexOf(net24(v.ip)) >= 0) return _('This address is already used by another network.');
  if (v.own.indexOf(info.uplink) >= 0) return _('This socket leads to the box: it must stay on the main network.');
  if (v.ssid && (v.ssid.length > 32 || !v.radios.length)) return _('Choose at least one Wi-Fi band, and a Wi-Fi name of 32 characters at most.');
  if (v.ssid && v.key && (v.key.length < 8 || v.key.length > 63)) return _('The Wi-Fi password needs 8 to 63 characters.');
  if (!v.own.length && !v.shared.length && !v.ssid) return _('Choose at least one socket or a Wi-Fi name.');
}

function suggest() {
  var n = 20, ids = read().map(function(v) { return v.id; }), used = uci.sections('network', 'interface')
    .reduce(function(a, s) { return a.concat(list(s.ipaddr).map(net24)); }, [ net24(info.subnet) ]);
  while (ids.indexOf(n) >= 0 || used.indexOf('192.168.' + n) >= 0) n += 10;
  return { id: n, name: '', ip: '192.168.' + n + '.1', own: [], shared: [], radios: [], ssid: '', key: '',
    internet: true, main: false, admin: false };
}

function apply() { return uci.save().then(function() { ui.hideModal(); return ui.changes.apply(true); }); }

function edit(old) {
  var v = old || suggest(), all = read(), f = {};
  var lent = {}, tagged = {};
  all.forEach(function(x) {
    if (old && x.id == old.id) return;
    x.own.forEach(function(p) { lent[p] = x.name; });
    x.shared.forEach(function(p) { tagged[p] = x.name; });
  });
  var br = mainBridge(), ports = list(br && br.ports).concat(v.own).concat(Object.keys(lent))
    .filter(function(p, i, a) { return p.indexOf('.') < 0 && a.indexOf(p) == i; }).sort(byPort);

  function text(k, val, type) {
    return f[k] = E('input', { 'class': 'cbi-input-text', 'type': type || 'text', 'value': val });
  }
  function tick(k, on, off) {
    return f[k] = E('input', { 'type': 'checkbox', 'checked': on ? '' : null, 'disabled': off ? '' : null });
  }
  function line(title, node, help) {
    return E('div', { 'class': 'cbi-value' }, [
      E('label', { 'class': 'cbi-value-title' }, title),
      E('div', { 'class': 'cbi-value-field' }, [ node, help ? E('div', { 'class': 'cbi-value-description' }, help) : '' ])
    ]);
  }
  function sockets(kind, chosen) {
    return E('div', {}, ports.map(function(p) {
      var why = lent[p] ? _('used by %s').format(lent[p]) :
        (kind == 'own' && p == info.uplink) ? _('leads to the box') :
        (kind == 'own' && tagged[p]) ? _('shared with %s').format(tagged[p]) :
        (info.carrier && info.carrier[p] == 1) ? _('something is plugged in') : '';
      var off = lent[p] || (kind == 'own' && (p == info.uplink || tagged[p]));
      return E('label', { 'style': 'display:block' }, [
        tick(kind + p, chosen.indexOf(p) >= 0, off), ' ', p, why ? ' (' + why + ')' : ''
      ]);
    }));
  }
  var radios = uci.sections('wireless', 'wifi-device');
  var err = E('p', { 'style': 'color:#c00;font-weight:bold' }, '');

  ui.showModal(old ? _('Modify "%s"').format(old.name) : _('New separate network'), [
    line(_('Name'), text('name', v.name), _('For example: Guests, Cameras.')),
    line(_('Sockets reserved for it'), sockets('own', v.own), _('Whatever is plugged in there joins this network and leaves the main one.')),
    line(_('Wi-Fi name'), text('ssid', v.ssid), _('Leave empty for no Wi-Fi.')),
    line(_('Wi-Fi password'), text('key', v.key), _('Leave empty for an open Wi-Fi.')),
    line(_('Wi-Fi bands'), E('div', {}, radios.map(function(r) {
      return E('label', { 'style': 'margin-right:1em' }, [
        tick('r_' + r['.name'], v.ssid ? v.radios.indexOf(r['.name']) >= 0 : true), ' ', RADIO[r.band] || r['.name'] ]);
    }))),
    line(_('Internet access'), tick('internet', v.internet)),
    line(_('Access to the main network'), tick('main', v.main), _('Leave unticked to keep it separate.')),
    line(_('Access to the router settings'), tick('admin', v.admin)),
    E('details', { 'open': v.shared.length ? '' : null }, [
      E('summary', { 'style': 'cursor:pointer;margin:1em 0' }, _('Advanced settings')),
      line(_('VLAN number'), text('id', v.id, 'number'), _('2 to 4094. Use the same one on the other switch.')),
      line(_('Router address'), text('ip', v.ip)),
      line(_('Sockets towards a switch that handles VLANs'), sockets('shared', v.shared),
        _('The socket stays on the main network and also carries this one (tagged).'))
    ]),
    err,
    E('div', { 'class': 'right' }, [
      E('button', { 'class': 'btn', 'click': ui.hideModal }, _('Cancel')), ' ',
      E('button', { 'class': 'btn cbi-button-positive', 'click': ui.createHandlerFn(null, function() {
        var n = {
          id: +f.id.value, name: f.name.value.trim(), ip: f.ip.value.trim(), ssid: f.ssid.value, key: f.key.value,
          own: ports.filter(function(p) { return f['own' + p].checked; }),
          shared: ports.filter(function(p) { return f['shared' + p].checked && !f['own' + p].checked; }),
          radios: radios.map(function(r) { return r['.name']; }).filter(function(r) { return f['r_' + r].checked; }),
          internet: f.internet.checked, main: f.main.checked, admin: f.admin.checked
        };
        var bad = check(n, old);
        if (bad) { err.textContent = bad; return; }
        if (old && old.id != n.id) erase(old.id);
        write(n);
        return apply();
      }) }, _('Save'))
    ])
  ]);
}

function remove(v) {
  ui.showModal(_('Delete "%s"?').format(v.name), [
    E('p', {}, _('Its sockets go back to the main network, and its Wi-Fi disappears.')),
    E('div', { 'class': 'right' }, [
      E('button', { 'class': 'btn', 'click': ui.hideModal }, _('Cancel')), ' ',
      E('button', { 'class': 'btn cbi-button-negative', 'click': ui.createHandlerFn(null, function() {
        erase(v.id); return apply();
      }) }, _('Delete'))
    ])
  ]);
}

return view.extend({
  load: function() {
    return Promise.all([
      fs.exec('/usr/libexec/luci-vlan-info').then(function(r) { info = JSON.parse(r.stdout); }),
      uci.load([ 'network', 'wireless', 'dhcp', 'firewall' ])
    ]);
  },
  /* used by the page and by the tests */
  logic: { read: read, write: write, erase: erase, check: check, suggest: suggest },
  render: function() {
    var rows = read().map(function(v) {
      var yes = _('Yes'), no = _('No');
      return E('tr', { 'class': 'tr' }, [
        E('td', { 'class': 'td' }, v.name), E('td', { 'class': 'td' }, String(v.id)), E('td', { 'class': 'td' }, v.ip),
        E('td', { 'class': 'td' }, v.own.concat(v.shared.map(function(p) { return p + ' ' + _('(shared)'); })).join(', ') || '-'),
        E('td', { 'class': 'td' }, v.ssid || '-'),
        E('td', { 'class': 'td' }, v.internet ? yes : no), E('td', { 'class': 'td' }, v.main ? yes : no),
        E('td', { 'class': 'td right' }, [
          E('button', { 'class': 'btn cbi-button-edit', 'click': function() { edit(v); } }, _('Modify')), ' ',
          E('button', { 'class': 'btn cbi-button-negative', 'click': function() { remove(v); } }, _('Delete'))
        ])
      ]);
    });
    var head = [ _('Name'), _('Number'), _('Router address'), _('Sockets'), _('Wi-Fi'), _('Internet'), _('Main network'), '' ];
    return E('div', { 'class': 'cbi-map' }, [
      E('h2', {}, _('VLAN (separate networks)')),
      E('p', {}, _('Create a network apart, for guests or cameras for example. Its devices do not see those of the main network.')),
      E('p', {}, _('Safety: if the router can no longer be reached after a change, it goes back to the previous settings by itself.')),
      E('div', { 'class': 'cbi-section' }, [
        rows.length ? E('table', { 'class': 'table' }, [
          E('tr', { 'class': 'tr table-titles' }, head.map(function(h) { return E('th', { 'class': 'th' }, h); }))
        ].concat(rows)) : E('p', {}, E('em', {}, _('No separate network yet.'))),
        E('p', {}, E('button', { 'class': 'btn cbi-button-add', 'click': function() { edit(); } }, _('Add a separate network')))
      ])
    ]);
  },
  handleSave: null, handleSaveApply: null, handleReset: null
});
