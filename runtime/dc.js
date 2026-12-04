/* Minimal Design-Component runtime for the offline export.
   Renders the <x-dc> template (sc-for / sc-if / {{holes}} / onClick) with React,
   and runs the page's own `class Component extends DCLogic`. */
(function () {
  var h = React.createElement;

  /* ---- blobs: /_blob/<id> -> local script (works from file://) ---- */
  var cache = {};
  function loadBlob(id) {
    if (cache[id]) return cache[id];
    cache[id] = new Promise(function (res, rej) {
      if (window.__BLOB && window.__BLOB[id]) return res(window.__BLOB[id]);
      var s = document.createElement('script');
      s.src = 'blob/' + id + '.js';
      s.onload = function () { res(window.__BLOB[id]); };
      s.onerror = function () { rej(new Error('blob ' + id)); };
      document.head.appendChild(s);
    });
    return cache[id];
  }
  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (u, o) {
    var m = typeof u === 'string' && u.match(/\/_blob\/([0-9a-f]{32})/);
    if (m) {
      return loadBlob(m[1]).then(function (obj) {
        return new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
      });
    }
    return realFetch(u, o);
  };

  /* ---- template -> React ---- */
  var EVT = { onclick: 'onClick', onmouseenter: 'onMouseEnter', onmouseleave: 'onMouseLeave', onmouseover: 'onMouseOver', onmouseout: 'onMouseOut', onchange: 'onChange', oninput: 'onInput', onkeydown: 'onKeyDown', onmousemove: 'onMouseMove' };
  var RENAME = { 'class': 'className', 'for': 'htmlFor', tabindex: 'tabIndex', colspan: 'colSpan', rowspan: 'rowSpan', viewbox: 'viewBox', 'xlink:href': 'xlinkHref' };
  var BOOL = { open: 1, hidden: 1, disabled: 1, checked: 1, selected: 1 };
  var HOLE = /\{\{\s*([^}]*?)\s*\}\}/g;
  var WHOLE = /^\s*\{\{\s*([^}]*?)\s*\}\}\s*$/;

  function lookup(path, scope) {
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    var parts = path.split('.'), v = scope[parts[0]];
    for (var i = 1; i < parts.length && v != null; i++) v = v[parts[i]];
    return v;
  }
  function interp(str, scope) {
    var w = str.match(WHOLE);
    if (w) return lookup(w[1], scope);
    return str.replace(HOLE, function (_, p) { var v = lookup(p, scope); return v == null ? '' : v; });
  }
  function styleObj(str) {
    var o = {};
    str.split(';').forEach(function (d) {
      var i = d.indexOf(':'); if (i < 0) return;
      var k = d.slice(0, i).trim(), v = d.slice(i + 1).trim(); if (!k) return;
      if (k.indexOf('--') === 0) o[k] = v;
      else o[k.replace(/-([a-z])/g, function (_, c) { return c.toUpperCase(); })] = v;
    });
    return o;
  }
  var kid = 0;
  function convert(node, scope, key) {
    if (node.nodeType === 3) {
      var t = node.nodeValue;
      if (t.indexOf('{{') < 0) return t;
      return t.replace(HOLE, function (_, p) { var v = lookup(p, scope); return v == null || v === false ? '' : v; });
    }
    if (node.nodeType !== 1) return null;
    var tag = node.localName;
    if (tag === 'helmet') return null;
    if (tag === 'sc-for' || (tag === 'template' && node.getAttribute('data-sc') === 'for')) {
      var list = interp(node.getAttribute('list') || '', scope) || [];
      var as = node.getAttribute('as') || 'item';
      return list.map(function (it, i) {
        var sc = Object.create(scope); sc[as] = it; sc.$index = i;
        return h(React.Fragment, { key: 'f' + key + ':' + i }, kids(node, sc));
      });
    }
    if (tag === 'sc-if' || (tag === 'template' && node.getAttribute('data-sc') === 'if')) {
      var val = interp(node.getAttribute('value') || '', scope);
      return val ? h(React.Fragment, { key: key }, kids(node, scope)) : null;
    }
    var props = { key: key };
    for (var a = 0; a < node.attributes.length; a++) {
      var n = node.attributes[a].name, val2 = node.attributes[a].value;
      if (n.indexOf('hint-placeholder') === 0) continue;
      var ln = n.toLowerCase();
      if (EVT[ln]) { var f = interp(val2, scope); if (typeof f === 'function') props[EVT[ln]] = f; continue; }
      var v2 = val2.indexOf('{{') >= 0 ? interp(val2, scope) : val2;
      if (n === 'style') { props.style = styleObj(String(v2 == null ? '' : v2)); continue; }
      if (BOOL[ln]) { props[ln] = v2 === '' || v2 === true || v2 === 'true'; continue; }
      if (ln === 'value' && tag === 'input') { props.defaultValue = v2; continue; }
      props[RENAME[ln] || n] = v2;
    }
    var VOID = { br: 1, img: 1, input: 1, hr: 1, link: 1, meta: 1 };
    if (VOID[tag]) return h(tag, props);
    return h.apply(null, [tag, props].concat(kids(node, scope)));
  }
  function kids(node, scope) {
    var out = [], c = (node.content || node).firstChild, i = 0;
    while (c) {
      var r = convert(c, scope, i++);
      if (r != null && r !== false) { if (Array.isArray(r)) out.push.apply(out, r); else out.push(r); }
      c = c.nextSibling;
    }
    return out;
  }

  class DCLogic extends React.Component {
    constructor(p) { super(p); this.state = null; }
    render() {
      var vals = this.renderVals ? this.renderVals() : {};
      return h(React.Fragment, null, kids(window.__DC_TPL, vals));
    }
  }
  window.DCLogic = DCLogic;

  window.addEventListener('DOMContentLoaded', function () {
    var tpl = document.getElementById('dc-template');
    window.__DC_TPL = tpl.content.firstElementChild || tpl.content;
    var code = document.getElementById('dc-script').textContent;
    var Component = (new Function(code + '\nreturn Component;'))();
    ReactDOM.createRoot(document.getElementById('root')).render(h(Component, {}));
  });
})();
