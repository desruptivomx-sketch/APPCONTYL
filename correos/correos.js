/* GENERADO desde el repositorio mailingycl (app/publicar.py). No editar aquí. */
(function () {
"use strict";
// Convierte una plantilla aprobada + el contenido que alguien escribió en el HTML final del correo.
// Mismo archivo para el editor (navegador), las pruebas (Node) y las funciones (Deno).
// La plantilla marca cada hueco con [[clave]]; campos.json dice qué tipo de dato va en cada uno.

function escapar(texto) {
  return String(texto ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function direccion(valor, { imagen = false } = {}) {
  const v = String(valor ?? "").trim();
  const ok = /^https:\/\/[^\s"<>]+$/.test(v) || (imagen && /^(data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+|[\w./-]+\.(png|jpe?g))$/.test(v));
  if (!ok) throw new Error(`Dirección no válida: "${v.slice(0, 60)}". Debe empezar con https://`);
  return escapar(v);
}

const tipos = {
  texto: (v) => escapar(String(v ?? "").replace(/\s+/g, " ").trim()),
  lineas: (v) => String(v ?? "").trim().split(/\n+/).map((l) => escapar(l.trim())).join("<br>"),
  parrafos: (v, campo) => {
    const p = String(v ?? "").trim().split(/\n\s*\n/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
    return p.map((x, i) => `<p style="${i === p.length - 1 ? campo.estilo_ultimo : campo.estilo}">${escapar(x)}</p>`).join("");
  },
  enlace: (v) => direccion(v),
  imagen: (v) => direccion(v, { imagen: true }),
};

// Devuelve la lista de problemas del contenido (vacía si todo está bien).
function revisar(campos, valores) {
  const problemas = [];
  for (const c of campos) {
    const v = String(valores[c.clave] ?? "").trim();
    if (!v) { problemas.push(`Falta: ${c.etiqueta}`); continue; }
    if (c.max && v.length > c.max) problemas.push(`${c.etiqueta}: ${v.length} caracteres, máximo ${c.max}`);
    if (c.tipo === "enlace" || c.tipo === "imagen") {
      try { tipos[c.tipo](v); } catch { problemas.push(`${c.etiqueta}: debe ser una dirección que empiece con https://`); }
    }
  }
  return problemas;
}

function render(plantilla, campos, valores) {
  let html = plantilla;
  for (const c of campos) {
    if (!tipos[c.tipo]) throw new Error(`Tipo de campo desconocido: ${c.tipo}`);
    html = html.replaceAll(`[[${c.clave}]]`, () => tipos[c.tipo](valores[c.clave], c));
  }
  const resto = html.match(/\[\[[^\]]*\]\]/);
  if (resto) throw new Error(`La plantilla tiene un hueco sin campo: ${resto[0]}`);
  return html;
}

function porDefecto(campos) {
  return Object.fromEntries(campos.map((c) => [c.clave, c.ejemplo]));
}

/* Sección Correos de la app de la parrilla. Fuente: repositorio mailingycl (app/correos.js).
   La copia que vive en la app se genera con app/publicar.py: no editarla ahí.
   Usa render() y revisar() de plantillas/render.js, que publicar.py antepone a este archivo. */
window.Correos = (function () {
  var sb, usuario, nombreDe, raiz, datos = null, abierto = null, valores = {}, sucio = false, guardando = null, tGuardar = 0, ultimoHtml = "", eligiendo = false;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var ASUNTO = { clave: "asunto", grupo: "Bandeja de entrada", etiqueta: "Asunto", tipo: "texto", max: 60 };
  var ETIQUETA = { borrador: "Borrador", listo: "Listo para revisión", aprobado: "Aprobado" };
  var q = function (sel) { return raiz.querySelector(sel); };
  var nom = function (email) { return email ? (nombreDe ? nombreDe(email) : email) : ""; };
  var fecha = function (iso) { try { return new Date(iso).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } };
  function error(e) { return (e && (e.message || e.error)) || "No se pudo completar. Revisa tu conexión e intenta de nuevo."; }
  function msg(t, mal) { var m = q("#co-msg"); if (m) { m.textContent = t || ""; m.classList.toggle("mal", !!mal); } }

  function iniciar(opciones) { sb = opciones.sb; usuario = opciones.usuario; nombreDe = opciones.nombreDe; raiz = document.getElementById("view-correos"); }

  async function mostrar() {
    if (!raiz || abierto || eligiendo) return;
    if (!datos) raiz.innerHTML = '<p class="note">Cargando correos…</p>';
    await cargar(); if (!abierto) pintarLista();
  }

  async function cargar() {
    var r = await sb.rpc("correos_inicio");
    if (r.error) { raiz.innerHTML = '<p class="co-msg mal">' + esc(error(r.error)) + "</p>"; datos = null; throw r.error; }
    datos = r.data; subirRecursos();
  }

  /* Las fotos de ejemplo de cada plantilla viven en el repositorio; la primera vez se copian al almacén público. */
  var recursosListos = false;
  async function subirRecursos() {
    if (recursosListos) return; recursosListos = true;
    for (var p of datos.plantillas) for (var r of (p.recursos || [])) {
      try {
        var url = sb.storage.from("mailing").getPublicUrl(r.ruta).data.publicUrl;
        var hay = await fetch(url, { method: "HEAD" }); if (hay.ok) continue;
        var arch = await fetch("correos/" + r.archivo); if (!arch.ok) continue;
        var blob = await arch.blob();
        await sb.storage.from("mailing").upload(r.ruta, blob, { contentType: blob.type, upsert: false, cacheControl: "31536000" });
      } catch (e) { recursosListos = false; }
    }
  }

  function plantillaDe(c) { return datos.plantillas.find(function (p) { return p.clave === c.plantilla; }); }

  /* ---------- Lista ---------- */
  function pintarLista() {
    var a = datos.ajustes || {};
    var estado = a.pausado ? "Envíos en pausa" : (a.modo === "prueba" ? "Modo prueba: solo salen correos al equipo" : "Envíos activos");
    var filas = datos.correos.map(function (c) {
      var quien = c.estado === "aprobado" ? "Aprobó " + nom(c.aprobado_por) + " · " + fecha(c.aprobado_en) : "Editó " + nom(c.editado_por || c.autor) + " · " + fecha(c.actualizado_en);
      return '<li><div class="grow"><b>' + esc(c.asunto || "Sin asunto") + "</b><small>" + esc(quien) + (c.enviados ? " · " + c.enviados + " enviados" : "") + '</small></div><span class="co-chip ' + c.estado + '">' + ETIQUETA[c.estado] + '</span><button class="btn ghost small" type="button" data-abrir="' + c.id + '">Abrir</button></li>';
    }).join("");
    var nueva = datos.plantillas.length
      ? '<button class="btn small" type="button" id="co-nuevo">+ Nuevo correo</button>'
      : "";
    var aprob = datos.admin ? '<section class="co-caja"><h3>Quién puede aprobar</h3><p class="co-sub">Cualquiera del equipo redacta y se envía pruebas. Solo estas personas aprueban un correo para envío.</p>' +
      datos.equipo.map(function (m) { var si = m.admin || datos.aprobadores.indexOf(m.email) >= 0; return '<label><input type="checkbox" data-aprob="' + esc(m.email) + '"' + (si ? " checked" : "") + (m.admin ? " disabled" : "") + "> " + esc(m.nombre || m.email) + (m.admin ? " (administra)" : "") + "</label>"; }).join("") + "</section>" : "";
    raiz.innerHTML = '<div class="co-cab"><div><h2>Correos</h2><p class="co-sub">Remitente: ' + esc(a.remitente || "") + " · " + esc(estado) + "</p></div>" + nueva + "</div>" +
      (datos.correos.length ? '<ul class="co-lista">' + filas + "</ul>" : '<div class="co-vacio"><p>Aún no hay correos. Empieza uno sobre la plantilla aprobada.</p></div>') +
      '<p class="co-msg" id="co-msg" role="status"></p>' + aprob;
  }

  /* ---------- Elegir plantilla ---------- */
  function nuevo() {
    eligiendo = true;
    var tarjetas = datos.plantillas.map(function (p, i) {
      return '<li class="co-pl"><div class="co-pl-mini" aria-hidden="true"><iframe tabindex="-1" data-mini="' + i + '" title=""></iframe></div><div class="co-pl-pie"><b>' + esc(p.nombre) + "</b><small>" + p.campos.length + ' campos editables: textos, enlaces y fotos</small><button class="btn small" type="button" data-plantilla="' + esc(p.clave) + '">Usar esta plantilla</button></div></li>';
    }).join("");
    raiz.innerHTML = '<div class="co-barra"><button class="btn ghost small" type="button" data-acc="lista">← Correos</button><span class="co-msg grow" id="co-msg" role="status"></span></div>' +
      '<div class="co-cab"><div><h2>Elige una plantilla</h2><p class="co-sub">Cada plantilla es un diseño aprobado: cambias el contenido, no la forma.</p></div></div><ul class="co-pls">' + tarjetas + "</ul>";
    raiz.querySelectorAll("iframe[data-mini]").forEach(function (f) {
      var p = datos.plantillas[Number(f.dataset.mini)], v = {};
      p.campos.forEach(function (c) { v[c.clave] = c.ejemplo; });
      try { f.srcdoc = render(p.html, p.campos, v).split("{{URL_BAJA}}").join("#"); } catch (e) {}
    });
    window.scrollTo(0, 0);
  }

  async function crear(clave, boton) {
    var p = datos.plantillas.find(function (x) { return x.clave === clave; }), v = {};
    if (!p) return;
    p.campos.forEach(function (c) { v[c.clave] = c.ejemplo; });
    boton.disabled = true; msg("Creando…");
    var r = await sb.rpc("correos_guardar", { p_id: null, p_plantilla: p.clave, p_asunto: "", p_contenido: v });
    if (r.error) { boton.disabled = false; return msg(error(r.error), true); }
    eligiendo = false; await cargar(); abrir(r.data);
  }

  /* ---------- Editor ---------- */
  function abrir(id) {
    var c = datos.correos.find(function (x) { return x.id === id; }); if (!c) return;
    var p = plantillaDe(c); if (!p) return msg("La plantilla de este correo ya no está instalada.", true);
    abierto = c; sucio = false; ultimoHtml = "";
    valores = { asunto: c.asunto || "" };
    p.campos.forEach(function (k) { var v = (c.contenido || {})[k.clave]; valores[k.clave] = typeof v === "string" ? v : ""; });
    pintarEditor(); window.scrollTo(0, 0);
  }

  function campos() { return [ASUNTO].concat(plantillaDe(abierto).campos); }
  function bloqueado() { return abierto.estado === "aprobado"; }

  function pintarEditor() {
    var grupos = [], porGrupo = {};
    campos().forEach(function (c) { if (!porGrupo[c.grupo]) { porGrupo[c.grupo] = []; grupos.push(c.grupo); } porGrupo[c.grupo].push(c); });
    var dis = bloqueado() ? " disabled" : "";
    var form = grupos.map(function (g) {
      return "<fieldset><legend>" + esc(g) + "</legend>" + porGrupo[g].map(function (c) {
        var id = "co-c-" + c.clave, cab = '<label for="' + id + '"><span>' + esc(c.etiqueta) + "</span>" + (c.max ? '<span class="n"></span>' : "") + "</label>", cuerpo;
        if (c.tipo === "imagen") cuerpo = '<div class="co-foto"><img alt="">' + (bloqueado() ? "" : '<span class="btn ghost small elegir">Cambiar foto<input type="file" accept="image/jpeg,image/png" id="' + id + '"></span>') + "</div>";
        else if (c.tipo === "parrafos" || c.tipo === "lineas" || c.tipo === "enlace") cuerpo = '<textarea id="' + id + '" rows="' + (c.tipo === "parrafos" ? 8 : 2) + '"' + (c.tipo === "enlace" ? ' spellcheck="false" inputmode="url"' : "") + dis + "></textarea>";
        else cuerpo = '<input type="text" id="' + id + '"' + dis + ">";
        return '<div class="co-campo" data-clave="' + c.clave + '">' + cab + cuerpo + "</div>";
      }).join("") + "</fieldset>";
    }).join("");
    var e = abierto.estado, b = [];
    if (e !== "aprobado") b.push('<button class="btn ghost small" type="button" data-acc="prueba">Enviarme una prueba</button>');
    if (e === "borrador") b.push('<button class="btn small" type="button" data-acc="listo">Marcar listo para revisión</button>');
    if (e === "listo") b.push('<button class="btn ghost small" type="button" data-acc="borrador">Regresar a borrador</button>');
    if (e !== "aprobado" && datos.aprobador) b.push('<button class="btn small" type="button" data-acc="aprobar">Aprobar</button>');
    if (e === "aprobado" && datos.aprobador) b.push('<button class="btn ghost small" type="button" data-acc="borrador">Reabrir para editar</button>');
    if (e !== "aprobado") b.push('<button class="btn ghost small" type="button" data-acc="eliminar">Eliminar</button>');
    raiz.innerHTML =
      '<div class="co-barra"><button class="btn ghost small" type="button" data-acc="volver">← Correos</button><span class="co-chip ' + e + '">' + ETIQUETA[e] + '</span><span class="co-msg grow" id="co-msg" role="status"></span>' + b.join("") + "</div>" +
      (e === "aprobado" ? '<p class="co-sub" style="margin-bottom:10px">Aprobado por ' + esc(nom(abierto.aprobado_por)) + ". Ya no se puede editar. El envío a parejas se programa cuando esté cargada la lista de contactos.</p>" : "") +
      '<div class="co-ed"><form class="co-form" id="co-form" autocomplete="off">' + form + '</form>' +
      '<div class="co-prev"><div class="co-prev-cab"><span class="co-sub" id="co-estado" role="status"></span><div class="co-ancho" role="group" aria-label="Ancho de la vista previa"><button type="button" data-ancho="escritorio" aria-pressed="true">Escritorio</button><button type="button" data-ancho="movil" aria-pressed="false">Móvil</button></div></div>' +
      '<ul class="co-pend hidden" id="co-pend"></ul><div class="co-marco" id="co-marco"><div class="co-bandeja"><b>' + esc((datos.ajustes || {}).remitente || "") + '</b><p><b style="display:inline" id="co-b-asunto"></b> <span class="pre" id="co-b-pre"></span></p></div><iframe id="co-iframe" title="Vista previa del correo"></iframe></div></div></div>';
    campos().forEach(function (c) { var el = q("#co-c-" + c.clave); if (el && c.tipo !== "imagen") el.value = valores[c.clave]; });
    pintar();
  }

  function alto() { var f = q("#co-iframe"); try { f.style.height = f.contentDocument.documentElement.scrollHeight + "px"; } catch (e) {} }

  function pintar() {
    var lista = campos(), problemas = revisar(lista, valores);
    lista.forEach(function (c) {
      var d = q('.co-campo[data-clave="' + c.clave + '"]'), v = String(valores[c.clave] || "").trim();
      d.classList.toggle("mal", !v || (c.max && v.length > c.max));
      var n = d.querySelector(".n"); if (n) { n.textContent = v.length + " / " + c.max; n.classList.toggle("pasado", v.length > c.max); }
      var im = d.querySelector(".co-foto img"); if (im && im.getAttribute("src") !== valores[c.clave]) im.src = valores[c.clave];
    });
    q("#co-b-asunto").textContent = valores.asunto; q("#co-b-pre").textContent = valores.preencabezado || "";
    var pend = q("#co-pend"); pend.innerHTML = problemas.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join(""); pend.classList.toggle("hidden", !problemas.length);
    q("#co-estado").textContent = problemas.length ? (problemas.length === 1 ? "Falta 1 cosa por corregir" : "Faltan " + problemas.length + " cosas por corregir") : "Completo";
    var html; try { html = render(plantillaDe(abierto).html, plantillaDe(abierto).campos, valores); } catch (e) { return; }
    if (html === ultimoHtml) return; ultimoHtml = html;
    var f = q("#co-iframe");
    f.onload = function () { alto(); Array.prototype.forEach.call(f.contentDocument.images, function (i) { i.addEventListener("load", alto); }); };
    f.srcdoc = html.replace("<head>", '<head><base target="_blank">').split("{{URL_BAJA}}").join("#");
  }

  function cambio(clave, valor) {
    valores[clave] = valor; sucio = true; pintar(); msg("Sin guardar…");
    clearTimeout(tGuardar); tGuardar = setTimeout(guardar, 1500);
  }

  async function guardar() {
    clearTimeout(tGuardar);
    if (guardando) await guardando;
    if (!sucio || !abierto || bloqueado()) return true;
    sucio = false; msg("Guardando…");
    var contenido = {}; plantillaDe(abierto).campos.forEach(function (c) { contenido[c.clave] = valores[c.clave]; });
    guardando = sb.rpc("correos_guardar", { p_id: abierto.id, p_plantilla: abierto.plantilla, p_asunto: valores.asunto, p_contenido: contenido });
    var r = await guardando; guardando = null;
    if (r.error) { sucio = true; msg(error(r.error), true); return false; }
    abierto.asunto = valores.asunto; abierto.contenido = contenido;
    if (!sucio) msg("Guardado");
    return true;
  }

  /* Reduce la foto a lo que el correo necesita y la sube al almacén público. */
  function reducir(archivo, ancho) {
    return new Promise(function (ok, mal) {
      var img = new Image(), url = URL.createObjectURL(archivo);
      img.onload = function () {
        var f = Math.min(1, ancho / img.naturalWidth), c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? ok(b) : mal(new Error("No se pudo preparar la foto")); }, "image/jpeg", 0.86);
      };
      img.onerror = function () { URL.revokeObjectURL(url); mal(new Error("Ese archivo no es una foto válida")); };
      img.src = url;
    });
  }
  async function subirFoto(clave, archivo) {
    try {
      msg("Subiendo foto…");
      var blob = await reducir(archivo, 1280);
      if (blob.size > 2 * 1024 * 1024) throw new Error("La foto pesa demasiado incluso reducida. Usa otra.");
      var ruta = "correos/" + abierto.id + "/" + clave + "-" + Date.now() + ".jpg";
      var r = await sb.storage.from("mailing").upload(ruta, blob, { contentType: "image/jpeg", upsert: false, cacheControl: "31536000" });
      if (r.error) throw r.error;
      cambio(clave, sb.storage.from("mailing").getPublicUrl(ruta).data.publicUrl);
    } catch (e) { msg(error(e), true); }
  }

  async function funcion(accion) {
    var r = await sb.functions.invoke("mailing-app", { body: { accion: accion, id: abierto.id } });
    if (!r.error) return r.data;
    var detalle = null; try { detalle = await r.error.context.json(); } catch (e) {}
    throw new Error(detalle ? detalle.error + (detalle.problemas ? " " + detalle.problemas.join(". ") : "") : error(r.error));
  }

  async function accion(a, boton) {
    if (a === "volver") { if (!(await guardar())) return; abierto = null; await cargar(); return pintarLista(); }
    if (a === "eliminar" && boton.dataset.seguro !== "1") { boton.dataset.seguro = "1"; boton.textContent = "¿Eliminar? Toca otra vez"; setTimeout(function () { boton.dataset.seguro = ""; boton.textContent = "Eliminar"; }, 4000); return; }
    boton.disabled = true;
    try {
      if (!(await guardar())) return;
      if (a === "prueba") { msg("Enviando prueba…"); var p = await funcion("prueba"); msg("Prueba enviada a " + p.para + ". Revisa tu bandeja."); return; }
      if (a === "aprobar") { msg("Aprobando…"); await funcion("aprobar"); }
      else if (a === "eliminar") { var r = await sb.rpc("correos_eliminar", { p_id: abierto.id }); if (r.error) throw r.error; abierto = null; await cargar(); return pintarLista(); }
      else { var s = await sb.rpc("correos_estado", { p_id: abierto.id, p_estado: a }); if (s.error) throw s.error; }
      var id = abierto.id; await cargar(); abrir(id);
    } catch (e) { msg(error(e), true); }
    finally { if (boton.isConnected) boton.disabled = false; }
  }

  document.addEventListener("click", function (e) {
    if (!raiz || !raiz.contains(e.target)) return;
    var b = e.target.closest("button"); if (!b) return;
    if (b.id === "co-nuevo") return nuevo();
    if (b.dataset.abrir) return abrir(b.dataset.abrir);
    if (b.dataset.plantilla) return crear(b.dataset.plantilla, b);
    if (b.dataset.acc === "lista") { eligiendo = false; return pintarLista(); }
    if (b.dataset.acc) return accion(b.dataset.acc, b);
    if (b.dataset.ancho) { raiz.querySelectorAll(".co-ancho button").forEach(function (o) { o.setAttribute("aria-pressed", String(o === b)); }); q("#co-marco").classList.toggle("movil", b.dataset.ancho === "movil"); setTimeout(alto, 300); }
  });
  document.addEventListener("input", function (e) {
    var d = raiz && e.target.closest && e.target.closest(".co-campo"); if (!d || !raiz.contains(d) || e.target.type === "file") return;
    cambio(d.dataset.clave, e.target.value);
  });
  document.addEventListener("change", async function (e) {
    if (!raiz || !raiz.contains(e.target)) return;
    if (e.target.type === "file" && e.target.files[0]) return subirFoto(e.target.closest(".co-campo").dataset.clave, e.target.files[0]);
    if (e.target.dataset.aprob) {
      var r = await sb.rpc("correos_aprobador", { p_email: e.target.dataset.aprob, p_puede: e.target.checked });
      if (r.error) { e.target.checked = !e.target.checked; msg(error(r.error), true); } else { msg("Guardado"); await cargar(); }
    }
  });
  document.addEventListener("submit", function (e) { if (e.target.id === "co-form") e.preventDefault(); });
  window.addEventListener("resize", function () { if (abierto) alto(); });
  window.addEventListener("beforeunload", function (e) { if (sucio) { guardar(); e.preventDefault(); e.returnValue = ""; } });

  return { iniciar: iniciar, mostrar: mostrar };
})();

})();
