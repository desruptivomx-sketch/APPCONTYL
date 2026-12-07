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
  var sb, usuario, nombreDe, raiz, datos = null, abierto = null, valores = {}, sucio = false, guardando = null, tGuardar = 0, ultimoHtml = "", eligiendo = false, envio = { ajustes: {}, listas: [], avance: {} };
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
    var r2 = await sb.rpc("correos_envio_inicio");
    envio = r2.error ? { ajustes: datos.ajustes || {}, listas: [], avance: {} } : r2.data;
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
    var a = Object.assign({}, datos.ajustes, envio.ajustes);
    var estado = textoMotor();
    var filas = datos.correos.map(function (c) {
      var quien = c.estado === "aprobado" ? "Aprobó " + nom(c.aprobado_por) + " · " + fecha(c.aprobado_en) : "Editó " + nom(c.editado_por || c.autor) + " · " + fecha(c.actualizado_en);
      return '<li><div class="grow"><b>' + esc(c.asunto || "Sin asunto") + "</b><small>" + esc(quien) + (c.enviados ? " · " + c.enviados + " enviados" : "") + '</small></div><span class="co-chip ' + c.estado + '">' + ETIQUETA[c.estado] + '</span><button class="btn ghost small" type="button" data-abrir="' + c.id + '">Abrir</button></li>';
    }).join("");
    var nueva = datos.plantillas.length
      ? '<button class="btn small" type="button" id="co-nuevo">+ Nuevo correo</button>'
      : "";
    var aprob = datos.admin ? '<section class="co-caja"><h3>Quién puede aprobar</h3><p class="co-sub">Cualquiera del equipo redacta y se envía pruebas. Solo estas personas aprueban un correo para envío.</p>' +
      datos.equipo.map(function (m) { var si = m.admin || datos.aprobadores.indexOf(m.email) >= 0; return '<label><input type="checkbox" data-aprob="' + esc(m.email) + '"' + (si ? " checked" : "") + (m.admin ? " disabled" : "") + "> " + esc(m.nombre || m.email) + (m.admin ? " (administra)" : "") + "</label>"; }).join("") + "</section>" : "";
    var verEnviados = datos.aprobador ? '<button class="btn ghost small" type="button" data-acc="enviados">Enviados</button>' : "";
    raiz.innerHTML = '<div class="co-cab"><div><h2>Correos</h2><p class="co-sub">Remitente: ' + esc(a.remitente || "") + " · " + esc(estado) + '</p></div><div class="co-fila" style="margin:0">' + verEnviados + nueva + "</div></div>" +
      (datos.correos.length ? '<ul class="co-lista">' + filas + "</ul>" : '<div class="co-vacio"><p>Aún no hay correos. Empieza uno sobre la plantilla aprobada.</p></div>') +
      '<p class="co-msg" id="co-msg" role="status"></p>' + cajaListas() + cajaMotor() + aprob;
    contarPegado();
  }

  function textoMotor() {
    var a = envio.ajustes || {};
    if (a.pausado) return "Envíos en pausa";
    if (a.modo === "prueba") return "Modo prueba: solo recibe el equipo";
    return "Envíos activos · " + (envio.enviados_hoy || 0) + " de " + a.tope_diario + " enviados hoy";
  }

  function cajaMotor() {
    if (!datos.admin) return "";
    var a = envio.ajustes || {};
    return '<section class="co-caja"><h3>Envíos</h3><p class="co-sub">' + esc(textoMotor()) + ". Salen de " + a.hora_inicio + " a " + a.hora_fin + " h, hasta " + a.tope_diario + " por día, en tandas cada 10 minutos." +
      (a.modo === "prueba" ? " En modo prueba, aunque se programe un envío, solo lo reciben los correos del equipo." : " Los envíos programados llegan a las parejas.") + '</p><div class="co-fila">' +
      '<button class="btn ' + (a.pausado ? "" : "ghost ") + 'small" type="button" data-motor="' + (a.pausado ? "activar" : "pausar") + '">' + (a.pausado ? "Activar envíos" : "Pausar envíos") + "</button>" +
      '<button class="btn ghost small" type="button" data-motor="' + (a.modo === "prueba" ? "real" : "prueba") + '">' + (a.modo === "prueba" ? "Pasar a envío real" : "Volver a modo prueba") + "</button></div></section>";
  }

  function cajaListas() {
    if (!datos.aprobador) return "";
    var filas = envio.listas.map(function (l) {
      return '<li><div class="grow"><b>' + esc(l.nombre) + "</b><small>" + l.total + " contactos · " + l.enviables + " pueden recibir" + (l.total - l.enviables ? " · " + (l.total - l.enviables) + " de baja" : "") + '</small></div><button class="btn ghost small" type="button" data-lista-borrar="' + l.id + '">Eliminar</button></li>';
    }).join("");
    return '<section class="co-caja"><h3>Listas de destinatarios</h3><p class="co-sub">Una lista es el grupo de parejas que recibirá un correo. Quien se dio de baja nunca recibe, aunque esté en la lista.</p>' +
      (filas ? '<ul class="co-lista">' + filas + "</ul>" : "") +
      '<form id="co-lista-form" class="co-nueva" autocomplete="off"><div class="co-campo"><label for="co-l-nombre"><span>Nombre de la lista nueva</span></label><input type="text" id="co-l-nombre" maxlength="80" placeholder="Leads de diciembre"></div>' +
      '<div class="co-campo"><label for="co-l-texto"><span>Contactos: uno por línea, correo y nombre separados por coma</span><span class="n" id="co-l-n"></span></label><textarea id="co-l-texto" rows="5" spellcheck="false" placeholder="pareja@correo.com, Emma"></textarea></div>' +
      '<div class="co-fila"><span class="btn ghost small elegir co-archivo">Cargar archivo CSV<input type="file" id="co-l-archivo" accept=".csv,text/csv,text/plain"></span><button class="btn small" type="submit">Guardar lista</button></div></form></section>';
  }

  /* Lee contactos pegados o de un CSV (por ejemplo, exportado de HubSpot). Devuelve [{email, nombre}]. */
  function leerContactos(texto) {
    var lineas = String(texto || "").split(/\r?\n/).filter(function (l) { return l.trim(); });
    if (!lineas.length) return [];
    var sep = [",", ";", "\t"].sort(function (x, y) { return lineas[0].split(y).length - lineas[0].split(x).length; })[0];
    var partir = function (l) {
      var out = [], cur = "", q = false;
      for (var i = 0; i < l.length; i++) { var ch = l[i];
        if (ch === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
        else if (ch === sep && !q) { out.push(cur); cur = ""; } else cur += ch; }
      out.push(cur); return out.map(function (x) { return x.trim(); });
    };
    var filas = lineas.map(partir), cab = filas[0].map(function (x) { return x.toLowerCase(); }), ce = -1, cn = -1;
    if (!cab.some(function (x) { return x.indexOf("@") >= 0; })) {
      ce = cab.findIndex(function (x) { return /e-?mail|correo/.test(x); });
      cn = cab.findIndex(function (x) { return /first.?name|nombre|^name$/.test(x); });
      if (ce >= 0) filas.shift(); else ce = -1;
    }
    return filas.map(function (f) {
      var ie = ce >= 0 ? ce : f.findIndex(function (x) { return x.indexOf("@") > 0; });
      if (ie < 0 || !f[ie]) return null;
      var n = cn >= 0 ? f[cn] : (ce >= 0 ? "" : (f.filter(function (x, i) { return i !== ie && x && x.indexOf("@") < 0; })[0] || ""));
      return { email: f[ie], nombre: n || "" };
    }).filter(Boolean);
  }
  function contarPegado() {
    var t = q("#co-l-texto"), n = q("#co-l-n"); if (!t || !n) return;
    var c = leerContactos(t.value).length; n.textContent = c ? c + (c === 1 ? " contacto" : " contactos") : "";
  }

  async function guardarLista() {
    var nombre = q("#co-l-nombre").value.trim(), filas = leerContactos(q("#co-l-texto").value);
    if (!nombre) return msg("Ponle nombre a la lista.", true);
    if (!filas.length) return msg("No encontré ningún correo en lo que pegaste.", true);
    msg("Guardando lista…");
    var r = await sb.rpc("correos_lista_guardar", { p_nombre: nombre, p_filas: filas });
    if (r.error) return msg(error(r.error), true);
    await cargar(); pintarLista();
    msg("Lista guardada: " + r.data.guardados + " contactos" + (r.data.descartados ? ". Se descartaron " + r.data.descartados + " por repetidos o mal escritos." : "."));
  }

  function dosToques(boton, pregunta) {
    if (boton.dataset.seguro === "1") return true;
    var antes = boton.textContent; boton.dataset.seguro = "1"; boton.textContent = pregunta;
    setTimeout(function () { if (boton.isConnected) { boton.dataset.seguro = ""; boton.textContent = antes; } }, 4500);
    return false;
  }

  async function motor(que, boton) {
    var a = envio.ajustes, pausado = a.pausado, modo = a.modo;
    if (que === "activar") pausado = false; else if (que === "pausar") pausado = true;
    else if (que === "prueba") modo = "prueba";
    else if (que === "real") { if (!dosToques(boton, "Las parejas recibirán correos. Toca otra vez")) return; modo = "produccion"; }
    var r = await sb.rpc("correos_ajustes", { p_pausado: pausado, p_modo: modo });
    if (r.error) return msg(error(r.error), true);
    await cargar(); pintarLista(); msg("Listo: " + textoMotor().toLowerCase() + ".");
  }

  async function borrarLista(id, boton) {
    if (!dosToques(boton, "¿Eliminar? Toca otra vez")) return;
    var r = await sb.rpc("correos_lista_eliminar", { p_id: id });
    if (r.error) return msg(error(r.error), true);
    await cargar(); pintarLista(); msg("Lista eliminada. Los contactos y su historial se conservan.");
  }

  /* Panel de envío de un correo aprobado */
  function panelEnvio() {
    var av = (envio.avance || {})[abierto.id], partes = [];
    if (av) { if (av.enviados) partes.push(av.enviados + " enviados"); if (av.pendientes) partes.push(av.pendientes + " pendientes"); if (av.fallidos) partes.push(av.fallidos + " fallidos"); if (av.cancelados) partes.push(av.cancelados + " cancelados"); }
    var avance = '<p class="co-sub">' + (partes.length ? esc(partes.join(" · ")) + (av.proximo && av.pendientes ? ". Siguiente tanda: " + esc(fecha(av.proximo)) : "") : "Todavía no se ha enviado a nadie.") + "</p>";
    if (!datos.aprobador) return '<section class="co-caja"><h3>Envío</h3>' + avance + "</section>";
    var a = envio.ajustes || {};
    var aviso = a.pausado ? "Los envíos están en pausa: lo que programes saldrá cuando quien administra los active." : (a.modo === "prueba" ? "Modo prueba: de la lista, solo recibirán los correos del equipo." : "Envíos activos: saldrá a las parejas en tandas, hasta " + a.tope_diario + " por día.");
    var opciones = envio.listas.map(function (l) { return '<option value="' + l.id + '">' + esc(l.nombre) + " (" + l.enviables + ")</option>"; }).join("");
    var cancelar = av && av.pendientes ? '<button class="btn ghost small" type="button" data-acc="cancelar-envio">Cancelar pendientes</button>' : "";
    return '<section class="co-caja"><h3>Enviar a parejas</h3>' + avance +
      '<div class="co-fila co-prog"><div class="co-campo co-ancha"><label for="co-directo"><span>Escribe uno o varios correos (uno por línea; el nombre es opcional: correo, nombre)</span><span class="n" id="co-directo-n"></span></label><textarea id="co-directo" rows="2" spellcheck="false" placeholder="pareja@correo.com, Emma"></textarea></div><button class="btn small" type="button" data-acc="programar-directo">Enviar a estos correos</button></div>' +
      (opciones ? '<div class="co-fila co-prog"><div class="co-campo"><label for="co-lista"><span>O elige una lista</span></label><select id="co-lista">' + opciones + '</select></div><button class="btn small" type="button" data-acc="programar">Enviar a la lista</button></div>' : "") +
      '<div class="co-fila co-prog"><div class="co-campo"><label for="co-cuando"><span>Cuándo (vacío: en la siguiente tanda)</span></label><input type="datetime-local" id="co-cuando"></div>' + cancelar + "</div>" +
      '<p class="co-sub">' + esc(aviso) + "</p></section>";
  }


  /* ---------- Enviados ---------- */
  var historial = null, filtro = "todos", busca = "";
  var ESTADO_ENVIO = { enviado: "Enviado", pendiente: "Pendiente", enviando: "Saliendo", fallido: "Falló", cancelado: "Cancelado" };
  function situacion(f) {
    if (f.entrega === "queja") return { t: "Marcó spam", c: "mal" };
    if (f.entrega === "rebote") return { t: "Rebotó", c: "mal" };
    if (f.estado === "enviado") return { t: f.entrega === "entregado" ? "Entregado" : "Enviado", c: "aprobado" };
    if (f.estado === "fallido") return { t: "Falló", c: "mal" };
    if (f.estado === "cancelado") return { t: "Cancelado", c: "" };
    return { t: ESTADO_ENVIO[f.estado] || f.estado, c: "listo" };
  }
  async function verEnviados() {
    eligiendo = true; msg("Cargando…");
    var r = await sb.rpc("correos_enviados", { p_limite: 500 });
    if (r.error) { eligiendo = false; return msg(error(r.error), true); }
    historial = r.data; filtro = "todos"; busca = ""; pintarEnviados(); window.scrollTo(0, 0);
  }
  function pintarEnviados() {
    var t = historial.totales, grupos = [["todos", "Todos"], ["enviado", "Enviados (" + t.enviados + ")"], ["pendiente", "Pendientes (" + t.pendientes + ")"], ["fallido", "Fallidos (" + t.fallidos + ")"], ["cancelado", "Cancelados (" + t.cancelados + ")"]];
    var b = busca.trim().toLowerCase();
    var filas = historial.filas.filter(function (f) {
      var e = f.estado === "enviando" ? "pendiente" : f.estado;
      return (filtro === "todos" || e === filtro) && (!b || (f.email + " " + (f.nombre || "") + " " + (f.asunto || "")).toLowerCase().indexOf(b) >= 0);
    });
    var cuerpo = filas.map(function (f) {
      var s = situacion(f), cuando = f.enviado_en ? fecha(f.enviado_en) : "Programado: " + fecha(f.programado_para);
      return "<tr><td><b>" + esc(f.nombre || f.email) + "</b>" + (f.nombre ? "<small>" + esc(f.email) + "</small>" : "") + "</td><td>" + esc(f.asunto || "Sin asunto") + (f.es_prueba ? ' <span class="co-chip">Prueba</span>' : "") + "</td><td>" + esc(cuando) + '</td><td><span class="co-chip ' + s.c + '">' + s.t + "</span>" + (f.error && f.estado !== "enviado" ? "<small>" + esc(f.error) + "</small>" : "") + "</td></tr>";
    }).join("");
    var viejo = q("#co-busca"), teniaFoco = viejo && document.activeElement === viejo;
    raiz.innerHTML = '<div class="co-barra"><button class="btn ghost small" type="button" data-acc="lista">← Correos</button><span class="co-msg grow" id="co-msg" role="status"></span></div>' +
      '<div class="co-cab"><div><h2>Enviados</h2><p class="co-sub">A quién se le envió cada correo y cómo terminó. Se muestran los ' + historial.filas.length + ' más recientes.</p></div></div>' +
      '<div class="co-fila co-filtros"><div class="co-ancho" role="group" aria-label="Filtrar por estado">' + grupos.map(function (g) { return '<button type="button" data-filtro="' + g[0] + '" aria-pressed="' + (filtro === g[0]) + '">' + g[1] + "</button>"; }).join("") + '</div><input type="search" id="co-busca" placeholder="Buscar correo, nombre o asunto" aria-label="Buscar" value="' + esc(busca) + '"></div>' +
      (filas.length ? '<div class="co-tabla"><table><thead><tr><th>Destinatario</th><th>Correo</th><th>Cuándo</th><th>Estado</th></tr></thead><tbody>' + cuerpo + "</tbody></table></div>"
        : '<div class="co-vacio"><p>' + (historial.filas.length ? "Nada coincide con ese filtro." : "Todavía no se ha enviado ni programado ningún correo.") + "</p></div>");
    if (teniaFoco) { var n = q("#co-busca"); n.focus(); n.setSelectionRange(busca.length, busca.length); }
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
    if (e !== "aprobado" && datos.aprobador) b.push('<button class="btn ghost small" type="button" data-acc="bandeja" title="Manda cuatro variantes a tu correo para ver cuál cae en Principal">Probar bandeja</button>');
    if (e === "borrador") b.push('<button class="btn small" type="button" data-acc="listo">Marcar listo para revisión</button>');
    if (e === "listo") b.push('<button class="btn ghost small" type="button" data-acc="borrador">Regresar a borrador</button>');
    if (e !== "aprobado" && datos.aprobador) b.push('<button class="btn small" type="button" data-acc="aprobar">Aprobar</button>');
    if (e === "aprobado" && datos.aprobador) b.push('<button class="btn ghost small" type="button" data-acc="borrador">Reabrir para editar</button>');
    if (e !== "aprobado") b.push('<button class="btn ghost small" type="button" data-acc="eliminar">Eliminar</button>');
    raiz.innerHTML =
      '<div class="co-barra"><button class="btn ghost small" type="button" data-acc="volver">← Correos</button><span class="co-chip ' + e + '">' + ETIQUETA[e] + '</span><span class="co-msg grow" id="co-msg" role="status"></span>' + b.join("") + "</div>" +
      (e === "aprobado" ? '<p class="co-sub" style="margin-bottom:10px">Aprobado por ' + esc(nom(abierto.aprobado_por)) + ". Ya no se puede editar.</p>" + panelEnvio() : "") +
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
    if (a === "programar") {
      var sel = q("#co-lista"), lista = envio.listas.find(function (l) { return l.id === sel.value; }), cuando = q("#co-cuando").value;
      if (!lista) return;
      if (!dosToques(boton, "¿Enviar a " + lista.enviables + "? Toca otra vez")) return;
      boton.disabled = true;
      var pr = await sb.rpc("correos_programar", { p_correo: abierto.id, p_lista: lista.id, p_cuando: cuando ? new Date(cuando).toISOString() : null });
      if (pr.error) { boton.disabled = false; return msg(error(pr.error), true); }
      var idp = abierto.id; await cargar(); abrir(idp);
      return msg("Programados: " + pr.data.programados + (pr.data.omitidos ? ". Omitidos: " + pr.data.omitidos + " (de baja o ya lo tenían)." : "."));
    }
    if (a === "programar-directo") {
      var filas = leerContactos(q("#co-directo").value), cuandoD = q("#co-cuando").value;
      if (!filas.length) return msg("Escribe al menos un correo.", true);
      if (!dosToques(boton, "¿Enviar a " + filas.length + (filas.length === 1 ? " correo" : " correos") + "? Toca otra vez")) return;
      boton.disabled = true;
      var pd = await sb.rpc("correos_programar_directo", { p_correo: abierto.id, p_filas: filas, p_cuando: cuandoD ? new Date(cuandoD).toISOString() : null });
      if (pd.error) { boton.disabled = false; return msg(error(pd.error), true); }
      var idd = abierto.id; await cargar(); abrir(idd);
      return msg("Programados: " + pd.data.programados + (pd.data.omitidos ? ". Omitidos: " + pd.data.omitidos + " (de baja o ya lo tenían)" : "") + (pd.data.mal_escritos ? ". Mal escritos: " + pd.data.mal_escritos : "") + ".");
    }
    if (a === "cancelar-envio") {
      if (!dosToques(boton, "¿Cancelar pendientes? Toca otra vez")) return;
      var ca = await sb.rpc("correos_cancelar", { p_correo: abierto.id });
      if (ca.error) return msg(error(ca.error), true);
      var idc = abierto.id; await cargar(); abrir(idc); return msg("Se cancelaron " + ca.data + " envíos pendientes.");
    }
    if (a === "eliminar" && boton.dataset.seguro !== "1") { boton.dataset.seguro = "1"; boton.textContent = "¿Eliminar? Toca otra vez"; setTimeout(function () { boton.dataset.seguro = ""; boton.textContent = "Eliminar"; }, 4000); return; }
    boton.disabled = true;
    try {
      if (!(await guardar())) return;
      if (a === "prueba") { msg("Enviando prueba…"); var p = await funcion("prueba"); msg("Prueba enviada a " + p.para + ". Revisa tu bandeja."); return; }
      if (a === "bandeja") {
        msg("Enviando cuatro variantes…"); var pb = await funcion("bandeja");
        return msg("Te mandé 4 correos a " + pb.para + ", con una letra al final del asunto. Dime en qué pestaña cayó cada uno. " + pb.variantes.join(" · "));
      }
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
    if (b.dataset.acc === "enviados") return verEnviados();
    if (b.dataset.filtro) { filtro = b.dataset.filtro; return pintarEnviados(); }
    if (b.dataset.motor) return motor(b.dataset.motor, b);
    if (b.dataset.listaBorrar) return borrarLista(b.dataset.listaBorrar, b);
    if (b.dataset.acc) return accion(b.dataset.acc, b);
    if (b.dataset.ancho) { raiz.querySelectorAll(".co-ancho button").forEach(function (o) { o.setAttribute("aria-pressed", String(o === b)); }); q("#co-marco").classList.toggle("movil", b.dataset.ancho === "movil"); setTimeout(alto, 300); }
  });
  document.addEventListener("input", function (e) {
    if (e.target.id === "co-l-texto") return contarPegado();
    if (e.target.id === "co-busca") { busca = e.target.value; return pintarEnviados(); }
    if (e.target.id === "co-directo") { var nd = leerContactos(e.target.value).length; q("#co-directo-n").textContent = nd ? nd + (nd === 1 ? " correo" : " correos") : ""; return; }
    var d = raiz && e.target.closest && e.target.closest(".co-campo[data-clave]"); if (!d || !raiz.contains(d) || e.target.type === "file") return;
    cambio(d.dataset.clave, e.target.value);
  });
  document.addEventListener("change", async function (e) {
    if (!raiz || !raiz.contains(e.target)) return;
    if (e.target.id === "co-l-archivo" && e.target.files[0]) { q("#co-l-texto").value = await e.target.files[0].text(); e.target.value = ""; return contarPegado(); }
    if (e.target.type === "file" && e.target.files[0]) return subirFoto(e.target.closest(".co-campo").dataset.clave, e.target.files[0]);
    if (e.target.dataset.aprob) {
      var r = await sb.rpc("correos_aprobador", { p_email: e.target.dataset.aprob, p_puede: e.target.checked });
      if (r.error) { e.target.checked = !e.target.checked; msg(error(r.error), true); } else { msg("Guardado"); await cargar(); }
    }
  });
  document.addEventListener("submit", function (e) {
    if (e.target.id === "co-form") e.preventDefault();
    if (e.target.id === "co-lista-form") { e.preventDefault(); guardarLista(); }
  });
  window.addEventListener("resize", function () { if (abierto) alto(); });
  window.addEventListener("beforeunload", function (e) { if (sucio) { guardar(); e.preventDefault(); e.returnValue = ""; } });

  return { iniciar: iniciar, mostrar: mostrar };
})();

})();
