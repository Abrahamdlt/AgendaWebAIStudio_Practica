'use strict';

/**
 * AgendaWeb — Lógica de aplicación en JavaScript puro (sin servidor).
 * Todos los eventos se guardan en el localStorage del navegador bajo
 * la clave "agendaweb.eventos".
 */
(function () {
  // Constantes del modelo de datos (idénticas a la versión PHP + MySQL)
  const CLAVE_STORAGE = 'agendaweb.eventos';
  const CATEGORIAS_VALIDAS = [
    'Trabajo',
    'Personal',
    'Estudio',
    'Ocio / Deporte',
  ];
  const CLASES_CATEGORIA = {
    Trabajo: 'categoria-trabajo',
    Personal: 'categoria-personal',
    Estudio: 'categoria-estudio',
    'Ocio / Deporte': 'categoria-ocio',
  };
  const LONGITUD_MAX_TITULO = 120;
  const LONGITUD_MAX_DESCRIPCION = 500;
  const RETRASO_BUSQUEDA_MS = 300;

  // Estado en memoria de la aplicación
  const estado = {
    eventos: [],
    idEnEdicion: null,
    filtroTexto: '',
    filtroCategoria: '',
    almacenamientoDanado: false,
    temporizadorBusqueda: null,
    accionPendienteModal: null,
  };

  // Referencias a elementos del DOM
  const dom = {
    avisoCorrupto: document.getElementById('aviso-corrupto'),
    textoAvisoCorrupto: document.getElementById('texto-aviso-corrupto'),
    btnReiniciarStorage: document.getElementById('btn-reiniciar-storage'),
    mensajeEstado: document.getElementById('mensaje-estado'),
    textoMensajeEstado: document.getElementById('texto-mensaje-estado'),
    btnCerrarEstado: document.getElementById('btn-cerrar-estado'),

    tituloFormulario: document.getElementById('titulo-formulario'),
    formulario: document.getElementById('form-evento'),
    campoId: document.getElementById('evento-id'),
    campoTitulo: document.getElementById('campo-titulo'),
    campoFecha: document.getElementById('campo-fecha'),
    campoHora: document.getElementById('campo-hora'),
    campoCategoria: document.getElementById('campo-categoria'),
    campoDescripcion: document.getElementById('campo-descripcion'),
    errorTitulo: document.getElementById('error-titulo'),
    errorFecha: document.getElementById('error-fecha'),
    errorHora: document.getElementById('error-hora'),
    errorCategoria: document.getElementById('error-categoria'),
    errorDescripcion: document.getElementById('error-descripcion'),
    contadorTitulo: document.getElementById('contador-titulo'),
    contadorDescripcion: document.getElementById('contador-descripcion'),
    btnGuardar: document.getElementById('btn-guardar'),
    btnCancelar: document.getElementById('btn-cancelar'),

    contadorEventos: document.getElementById('contador-eventos'),
    filtroTexto: document.getElementById('filtro-texto'),
    filtroCategoria: document.getElementById('filtro-categoria'),
    btnLimpiarFiltros: document.getElementById('btn-limpiar-filtros'),
    listaEventos: document.getElementById('lista-eventos'),
    estadoVacio: document.getElementById('estado-vacio'),
    textoEstadoVacio: document.getElementById('texto-estado-vacio'),

    btnExportar: document.getElementById('btn-exportar'),
    btnImportar: document.getElementById('btn-importar'),
    inputImportar: document.getElementById('input-importar'),

    modal: document.getElementById('modal-confirmacion'),
    modalTitulo: document.getElementById('modal-titulo'),
    modalMensaje: document.getElementById('modal-mensaje'),
    modalBtnCancelar: document.getElementById('modal-btn-cancelar'),
    modalBtnConfirmar: document.getElementById('modal-btn-confirmar'),
  };

  /* ========================================================================
     1. PERSISTENCIA EN LOCALSTORAGE (únicas dos funciones que leen/escriben)
     ======================================================================== */

  /**
   * Lee los eventos guardados en localStorage.
   * Si el JSON está dañado o no respeta el modelo, no borra nada y avisa.
   */
  function cargarEventos() {
    let textoCrudo = null;

    try {
      textoCrudo = window.localStorage.getItem(CLAVE_STORAGE);
    } catch (_error) {
      return {
        ok: false,
        eventos: [],
        motivo: 'No fue posible acceder al localStorage de este navegador.',
      };
    }

    // Primera visita: aún no hay datos guardados, arrancamos con agenda vacía
    if (textoCrudo === null || textoCrudo.trim() === '') {
      return { ok: true, eventos: [] };
    }

    let datos = null;
    try {
      datos = JSON.parse(textoCrudo);
    } catch (_error) {
      return {
        ok: false,
        eventos: [],
        motivo:
          'Los datos guardados en localStorage ("agendaweb.eventos") están dañados y no son JSON válido. No se borró nada sin tu permiso.',
      };
    }

    const revision = validarArregloEventos(datos);
    if (!revision.valido) {
      return {
        ok: false,
        eventos: [],
        motivo:
          'Los datos guardados en localStorage ("agendaweb.eventos") no cumplen con el formato esperado. No se borró nada sin tu permiso.',
      };
    }

    return { ok: true, eventos: datos };
  }

  /**
   * Guarda el arreglo completo de eventos en localStorage como texto JSON.
   */
  function guardarEventos(eventos) {
    try {
      const jsonTexto = JSON.stringify(eventos);
      window.localStorage.setItem(CLAVE_STORAGE, jsonTexto);
      return true;
    } catch (_error) {
      mostrarMensajeEstado(
        'No se pudieron guardar los cambios en localStorage (espacio lleno o acceso bloqueado).',
        'peligro'
      );
      return false;
    }
  }

  /* ========================================================================
     2. VALIDACIÓN DEL MODELO DE DATOS Y DEL FORMULARIO
     ======================================================================== */

  /** Verifica que la fecha tenga formato AAAA-MM-DD y exista en el calendario. */
  function esFechaValida(valor) {
    if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
      return false;
    }

    const partes = valor.split('-').map(Number);
    const anio = partes[0];
    const mes = partes[1];
    const dia = partes[2];

    const fecha = new Date(Date.UTC(anio, mes - 1, dia));
    return (
      fecha.getUTCFullYear() === anio &&
      fecha.getUTCMonth() === mes - 1 &&
      fecha.getUTCDate() === dia
    );
  }

  /** Verifica que la hora sea vacía ("") o tenga formato HH:MM (24 h). */
  function esHoraValida(valor) {
    if (typeof valor !== 'string') {
      return false;
    }
    if (valor === '') {
      return true;
    }
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(valor);
  }

  /** Verifica que creadoEn sea una fecha/hora válida y real en formato ISO 8601. */
  function esFechaIsoValida(valor) {
    if (typeof valor !== 'string' || valor.trim() === '') {
      return false;
    }

    const patronIso =
      /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,6})?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;
    const coincidencia = patronIso.exec(valor);
    if (!coincidencia) {
      return false;
    }

    // Validamos que la fecha del calendario exista realmente (ej. rechaza 2026-02-30)
    const parteFecha = coincidencia[1];
    return esFechaValida(parteFecha) && !Number.isNaN(Date.parse(valor));
  }

  /** Comprueba si un objeto cumple exactamente el modelo de datos de AgendaWeb. */
  function validarEvento(objeto) {
    if (typeof objeto !== 'object' || objeto === null || Array.isArray(objeto)) {
      return 'debe ser un objeto válido.';
    }

    if (typeof objeto.id !== 'string' || objeto.id.trim() === '') {
      return 'el campo "id" debe ser un texto no vacío.';
    }

    if (
      typeof objeto.titulo !== 'string' ||
      objeto.titulo.trim().length === 0 ||
      objeto.titulo.trim().length > LONGITUD_MAX_TITULO
    ) {
      return `el campo "titulo" es obligatorio y debe tener máximo ${LONGITUD_MAX_TITULO} caracteres.`;
    }

    if (!esFechaValida(objeto.fecha)) {
      return 'el campo "fecha" debe ser una fecha válida con formato AAAA-MM-DD.';
    }

    if (!esHoraValida(objeto.hora)) {
      return 'el campo "hora" debe estar vacío o tener formato HH:MM.';
    }

    if (!CATEGORIAS_VALIDAS.includes(objeto.categoria)) {
      return `el campo "categoria" debe ser una de: ${CATEGORIAS_VALIDAS.join(', ')}.`;
    }

    if (
      typeof objeto.descripcion !== 'string' ||
      objeto.descripcion.length > LONGITUD_MAX_DESCRIPCION
    ) {
      return `el campo "descripcion" debe ser texto de máximo ${LONGITUD_MAX_DESCRIPCION} caracteres.`;
    }

    if (!esFechaIsoValida(objeto.creadoEn)) {
      return 'el campo "creadoEn" debe ser una fecha y hora en formato ISO 8601.';
    }

    return null;
  }

  /** Valida un arreglo completo de eventos (usado al cargar y al importar JSON). */
  function validarArregloEventos(datos) {
    if (!Array.isArray(datos)) {
      return {
        valido: false,
        error: 'El archivo JSON debe contener un arreglo de eventos.',
      };
    }

    const idsVistos = new Set();

    for (let i = 0; i < datos.length; i += 1) {
      const errorEvento = validarEvento(datos[i]);
      if (errorEvento) {
        return {
          valido: false,
          error: `Evento #${i + 1} inválido: ${errorEvento}`,
        };
      }

      if (idsVistos.has(datos[i].id)) {
        return {
          valido: false,
          error: `Evento #${i + 1} inválido: el "id" está duplicado.`,
        };
      }
      idsVistos.add(datos[i].id);
    }

    return { valido: true, error: null };
  }

  /** Muestra u oculta un mensaje de error junto a un campo específico del formulario. */
  function establecerErrorCampo(campo, elementoError, mensaje) {
    elementoError.textContent = mensaje;
    if (mensaje) {
      campo.setAttribute('aria-invalid', 'true');
    } else {
      campo.removeAttribute('aria-invalid');
    }
  }

  /** Limpia todos los mensajes de error inline del formulario. */
  function limpiarErroresFormulario() {
    establecerErrorCampo(dom.campoTitulo, dom.errorTitulo, '');
    establecerErrorCampo(dom.campoFecha, dom.errorFecha, '');
    establecerErrorCampo(dom.campoHora, dom.errorHora, '');
    establecerErrorCampo(dom.campoCategoria, dom.errorCategoria, '');
    establecerErrorCampo(dom.campoDescripcion, dom.errorDescripcion, '');
  }

  /** Valida todos los campos del formulario y enfoca el primer campo con error. */
  function validarFormulario() {
    limpiarErroresFormulario();

    const titulo = dom.campoTitulo.value.trim();
    const fecha = dom.campoFecha.value.trim();
    const hora = dom.campoHora.value.trim();
    const categoria = dom.campoCategoria.value;
    const descripcion = dom.campoDescripcion.value.trim();

    let primerCampoInvalido = null;

    if (titulo.length === 0) {
      establecerErrorCampo(
        dom.campoTitulo,
        dom.errorTitulo,
        'Escribe un título para el evento.'
      );
      primerCampoInvalido = primerCampoInvalido || dom.campoTitulo;
    } else if (titulo.length > LONGITUD_MAX_TITULO) {
      establecerErrorCampo(
        dom.campoTitulo,
        dom.errorTitulo,
        `El título no puede superar ${LONGITUD_MAX_TITULO} caracteres.`
      );
      primerCampoInvalido = primerCampoInvalido || dom.campoTitulo;
    }

    const fechaInvalidaNativa = Boolean(
      dom.campoFecha.validity && dom.campoFecha.validity.badInput
    );
    const horaInvalidaNativa = Boolean(
      dom.campoHora.validity && dom.campoHora.validity.badInput
    );

    if (fechaInvalidaNativa) {
      establecerErrorCampo(
        dom.campoFecha,
        dom.errorFecha,
        'Ingresa una fecha válida (AAAA-MM-DD).'
      );
      primerCampoInvalido = primerCampoInvalido || dom.campoFecha;
    } else if (fecha === '') {
      establecerErrorCampo(
        dom.campoFecha,
        dom.errorFecha,
        'Selecciona la fecha del evento.'
      );
      primerCampoInvalido = primerCampoInvalido || dom.campoFecha;
    } else if (!esFechaValida(fecha)) {
      establecerErrorCampo(
        dom.campoFecha,
        dom.errorFecha,
        'Ingresa una fecha válida (AAAA-MM-DD).'
      );
      primerCampoInvalido = primerCampoInvalido || dom.campoFecha;
    }

    if (horaInvalidaNativa || (hora !== '' && !esHoraValida(hora))) {
      establecerErrorCampo(
        dom.campoHora,
        dom.errorHora,
        'Ingresa una hora válida (HH:MM) o deja el campo vacío.'
      );
      primerCampoInvalido = primerCampoInvalido || dom.campoHora;
    }

    if (!CATEGORIAS_VALIDAS.includes(categoria)) {
      establecerErrorCampo(
        dom.campoCategoria,
        dom.errorCategoria,
        'Elige una de las cuatro categorías disponibles.'
      );
      primerCampoInvalido = primerCampoInvalido || dom.campoCategoria;
    }

    if (descripcion.length > LONGITUD_MAX_DESCRIPCION) {
      establecerErrorCampo(
        dom.campoDescripcion,
        dom.errorDescripcion,
        `La descripción no puede superar ${LONGITUD_MAX_DESCRIPCION} caracteres.`
      );
      primerCampoInvalido = primerCampoInvalido || dom.campoDescripcion;
    }

    if (primerCampoInvalido) {
      primerCampoInvalido.focus();
      return { valido: false, datos: null };
    }

    return {
      valido: true,
      datos: { titulo, fecha, hora, categoria, descripcion },
    };
  }

  /* ========================================================================
     3. UTILIDADES DE TEXTO, FORMATO Y ORDENAMIENTO
     ======================================================================== */

  /** Normaliza texto eliminando acentos y pasando a minúsculas para buscar. */
  function normalizarTexto(texto) {
    return texto
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  /** Convierte AAAA-MM-DD en DD/MM/AAAA para mostrarlo en las tarjetas. */
  function formatearFecha(fechaIso) {
    const partes = fechaIso.split('-');
    return `${partes[2]}/${partes[1]}/${partes[0]}`;
  }

  /** Devuelve el texto del contador con singular y plural correctos. */
  function formatearContador(cantidad, hayFiltroActivo) {
    if (hayFiltroActivo) {
      return cantidad === 1
        ? '1 evento encontrado'
        : `${cantidad} eventos encontrados`;
    }
    return cantidad === 1
      ? '1 evento registrado'
      : `${cantidad} eventos registrados`;
  }

  /**
   * Ordena los eventos por fecha y hora (los más próximos primero).
   * Los eventos sin hora aparecen después de los que tienen hora ese mismo día.
   */
  function ordenarEventos(lista) {
    return lista.slice().sort(function (a, b) {
      if (a.fecha !== b.fecha) {
        return a.fecha.localeCompare(b.fecha);
      }

      const horaA = a.hora || '99:99';
      const horaB = b.hora || '99:99';
      if (horaA !== horaB) {
        return horaA.localeCompare(horaB);
      }

      return a.creadoEn.localeCompare(b.creadoEn);
    });
  }

  /** Genera un identificador único usando crypto.randomUUID(). */
  function generarId() {
    return window.crypto.randomUUID();
  }

  /* ========================================================================
     4. INTERFAZ, AVISOS Y MODAL DE CONFIRMACIÓN
     ======================================================================== */

  function actualizarContadoresCaracteres() {
    dom.contadorTitulo.textContent = `${dom.campoTitulo.value.length}/${LONGITUD_MAX_TITULO}`;
    dom.contadorDescripcion.textContent = `${dom.campoDescripcion.value.length}/${LONGITUD_MAX_DESCRIPCION}`;
  }

  function mostrarMensajeEstado(texto, tipo) {
    dom.textoMensajeEstado.textContent = texto;
    dom.mensajeEstado.classList.remove('aviso-exito', 'aviso-peligro');
    if (tipo === 'exito') {
      dom.mensajeEstado.classList.add('aviso-exito');
    } else if (tipo === 'peligro') {
      dom.mensajeEstado.classList.add('aviso-peligro');
    }
    dom.mensajeEstado.hidden = false;
  }

  function ocultarMensajeEstado() {
    dom.mensajeEstado.hidden = true;
    dom.textoMensajeEstado.textContent = '';
  }

  function mostrarAvisoCorrupto(motivo) {
    dom.textoAvisoCorrupto.textContent = motivo;
    dom.avisoCorrupto.hidden = false;
  }

  function ocultarAvisoCorrupto() {
    dom.avisoCorrupto.hidden = true;
  }

  /** Abre el <dialog> de confirmación sin usar window.confirm ni innerHTML. */
  function abrirConfirmacion(opciones) {
    dom.modalTitulo.textContent = opciones.titulo;
    dom.modalMensaje.textContent = opciones.mensaje;
    dom.modalBtnConfirmar.textContent = opciones.textoConfirmar || 'Confirmar';
    estado.accionPendienteModal = opciones.alConfirmar;

    if (typeof dom.modal.showModal === 'function') {
      dom.modal.showModal();
    } else {
      dom.modal.setAttribute('open', '');
    }
    dom.modalBtnCancelar.focus();
  }

  function cerrarConfirmacion() {
    estado.accionPendienteModal = null;
    if (typeof dom.modal.close === 'function' && dom.modal.open) {
      dom.modal.close();
    } else {
      dom.modal.removeAttribute('open');
    }
  }

  /* ========================================================================
     5. RENDERIZADO SEGURO DEL TABLERO (solo createElement y textContent)
     ======================================================================== */

  /** Crea el nodo DOM de una tarjeta de evento evitando por completo innerHTML. */
  function crearTarjetaEvento(evento) {
    const tarjeta = document.createElement('article');
    tarjeta.className = 'tarjeta-evento';
    if (estado.idEnEdicion === evento.id) {
      tarjeta.classList.add('tarjeta-evento-editando');
    }

    // Fila de metadatos: categoría · DD/MM/AAAA · HH:MM
    const metadatos = document.createElement('div');
    metadatos.className = 'tarjeta-metadatos';

    const spanCategoria = document.createElement('span');
    spanCategoria.className = `tarjeta-categoria ${CLASES_CATEGORIA[evento.categoria] || ''}`;
    spanCategoria.textContent = evento.categoria;
    metadatos.appendChild(spanCategoria);

    const sepFecha = document.createElement('span');
    sepFecha.className = 'separador-meta';
    sepFecha.setAttribute('aria-hidden', 'true');
    sepFecha.textContent = '·';
    metadatos.appendChild(sepFecha);

    const tiempoFecha = document.createElement('time');
    tiempoFecha.dateTime = evento.fecha;
    tiempoFecha.textContent = formatearFecha(evento.fecha);
    metadatos.appendChild(tiempoFecha);

    if (evento.hora) {
      const sepHora = document.createElement('span');
      sepHora.className = 'separador-meta';
      sepHora.setAttribute('aria-hidden', 'true');
      sepHora.textContent = '·';
      metadatos.appendChild(sepHora);

      const tiempoHora = document.createElement('time');
      tiempoHora.dateTime = `${evento.fecha}T${evento.hora}`;
      tiempoHora.textContent = evento.hora;
      metadatos.appendChild(tiempoHora);
    }

    tarjeta.appendChild(metadatos);

    // Título (textContent garantiza que etiquetas como <b>hola</b> se vean literales)
    const titulo = document.createElement('h3');
    titulo.className = 'tarjeta-titulo';
    titulo.textContent = evento.titulo;
    tarjeta.appendChild(titulo);

    // Descripción opcional
    if (evento.descripcion) {
      const descripcion = document.createElement('p');
      descripcion.className = 'tarjeta-descripcion';
      descripcion.textContent = evento.descripcion;
      tarjeta.appendChild(descripcion);
    }

    // Botones de acción: Editar y Borrar
    const acciones = document.createElement('div');
    acciones.className = 'tarjeta-acciones';

    const btnEditar = document.createElement('button');
    btnEditar.type = 'button';
    btnEditar.className = 'boton boton-secundario boton-compacto';
    btnEditar.textContent = 'Editar';
    btnEditar.addEventListener('click', function () {
      iniciarEdicion(evento.id);
    });

    const btnBorrar = document.createElement('button');
    btnBorrar.type = 'button';
    btnBorrar.className = 'boton boton-peligro-suave boton-compacto';
    btnBorrar.textContent = 'Borrar';
    btnBorrar.addEventListener('click', function () {
      solicitarBorrado(evento);
    });

    acciones.appendChild(btnEditar);
    acciones.appendChild(btnBorrar);
    tarjeta.appendChild(acciones);

    return tarjeta;
  }

  /** Filtra, ordena y dibuja el tablero "Mis eventos" y su contador. */
  function renderizarTablero() {
    const textoBuscado = normalizarTexto(estado.filtroTexto.trim());
    const categoriaBuscada = estado.filtroCategoria;
    const hayFiltroActivo = textoBuscado !== '' || categoriaBuscada !== '';

    dom.btnLimpiarFiltros.hidden = !hayFiltroActivo;

    // Filtramos por texto (título o descripción, sin acentos ni mayúsculas) y categoría
    const eventosFiltrados = estado.eventos.filter(function (evento) {
      if (categoriaBuscada && evento.categoria !== categoriaBuscada) {
        return false;
      }

      if (textoBuscado) {
        const enTitulo = normalizarTexto(evento.titulo).includes(textoBuscado);
        const enDescripcion = normalizarTexto(evento.descripcion).includes(
          textoBuscado
        );
        return enTitulo || enDescripcion;
      }

      return true;
    });

    const eventosOrdenados = ordenarEventos(eventosFiltrados);

    // Actualizamos el contador con singular/plural y contexto correcto
    dom.contadorEventos.textContent = formatearContador(
      eventosOrdenados.length,
      hayFiltroActivo
    );

    // Limpiamos y volvemos a construir las tarjetas de forma segura
    dom.listaEventos.replaceChildren();

    if (eventosOrdenados.length === 0) {
      dom.estadoVacio.hidden = false;
      dom.textoEstadoVacio.textContent =
        estado.eventos.length === 0
          ? 'Aún no tienes eventos registrados.'
          : 'Sin resultados para tu búsqueda.';
      return;
    }

    dom.estadoVacio.hidden = true;
    const fragmento = document.createDocumentFragment();
    eventosOrdenados.forEach(function (evento) {
      fragmento.appendChild(crearTarjetaEvento(evento));
    });
    dom.listaEventos.appendChild(fragmento);
  }

  /* ========================================================================
     6. OPERACIONES CRUD (Crear, Editar, Borrar)
     ======================================================================== */

  function guardarEventoValidado(datos) {
    let listaActualizada = [];
    let mensajeExito = '';

    if (estado.idEnEdicion) {
      // Actualización de evento existente conservando id y creadoEn
      listaActualizada = estado.eventos.map(function (evento) {
        if (evento.id !== estado.idEnEdicion) {
          return evento;
        }
        return {
          id: evento.id,
          titulo: datos.titulo,
          fecha: datos.fecha,
          hora: datos.hora,
          categoria: datos.categoria,
          descripcion: datos.descripcion,
          creadoEn: evento.creadoEn,
        };
      });
      mensajeExito = 'Evento actualizado correctamente.';
    } else {
      // Creación de evento nuevo con UUID y marca de tiempo ISO 8601
      const nuevoEvento = {
        id: generarId(),
        titulo: datos.titulo,
        fecha: datos.fecha,
        hora: datos.hora,
        categoria: datos.categoria,
        descripcion: datos.descripcion,
        creadoEn: new Date().toISOString(),
      };
      listaActualizada = estado.eventos.concat([nuevoEvento]);
      mensajeExito = 'Evento registrado correctamente.';
    }

    if (!guardarEventos(listaActualizada)) {
      return;
    }

    estado.eventos = listaActualizada;
    estado.almacenamientoDanado = false;
    ocultarAvisoCorrupto();
    cancelarEdicion();
    renderizarTablero();
    mostrarMensajeEstado(mensajeExito, 'exito');
  }

  function manejarEnvioFormulario(eventoDOM) {
    eventoDOM.preventDefault();
    ocultarMensajeEstado();

    const resultado = validarFormulario();
    if (!resultado.valido) {
      return;
    }

    // Si localStorage estaba dañado, pedimos confirmación antes de sobrescribirlo
    if (estado.almacenamientoDanado) {
      abrirConfirmacion({
        titulo: 'Reemplazar almacenamiento dañado',
        mensaje:
          'Actualmente hay datos dañados en localStorage. Si guardas este evento, se reemplazará ese contenido por tu nueva agenda. ¿Deseas continuar?',
        textoConfirmar: 'Sí, guardar evento',
        alConfirmar: function () {
          guardarEventoValidado(resultado.datos);
        },
      });
      return;
    }

    guardarEventoValidado(resultado.datos);
  }

  function iniciarEdicion(id) {
    const evento = estado.eventos.find(function (item) {
      return item.id === id;
    });
    if (!evento) {
      return;
    }

    limpiarErroresFormulario();
    ocultarMensajeEstado();

    estado.idEnEdicion = evento.id;
    dom.campoId.value = evento.id;
    dom.campoTitulo.value = evento.titulo;
    dom.campoFecha.value = evento.fecha;
    dom.campoHora.value = evento.hora;
    dom.campoCategoria.value = evento.categoria;
    dom.campoDescripcion.value = evento.descripcion;

    dom.tituloFormulario.textContent = 'Editar evento';
    dom.btnGuardar.textContent = 'Guardar cambios';
    dom.btnCancelar.hidden = false;

    actualizarContadoresCaracteres();
    renderizarTablero();

    dom.formulario.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    dom.campoTitulo.focus();
  }

  function cancelarEdicion() {
    estado.idEnEdicion = null;
    dom.formulario.reset();
    dom.campoId.value = '';
    dom.tituloFormulario.textContent = 'Nuevo evento';
    dom.btnGuardar.textContent = 'Guardar evento';
    dom.btnCancelar.hidden = true;
    limpiarErroresFormulario();
    actualizarContadoresCaracteres();
    renderizarTablero();
  }

  function solicitarBorrado(evento) {
    abrirConfirmacion({
      titulo: 'Borrar evento',
      mensaje: `¿Seguro que deseas borrar "${evento.titulo}"? Esta acción no se puede deshacer.`,
      textoConfirmar: 'Borrar evento',
      alConfirmar: function () {
        const listaActualizada = estado.eventos.filter(function (item) {
          return item.id !== evento.id;
        });

        if (!guardarEventos(listaActualizada)) {
          return;
        }

        estado.eventos = listaActualizada;
        if (estado.idEnEdicion === evento.id) {
          cancelarEdicion();
        } else {
          renderizarTablero();
        }
        mostrarMensajeEstado('Evento borrado.', 'exito');
      },
    });
  }

  /* ========================================================================
     7. EXPORTAR E IMPORTAR RESPALDO JSON
     ======================================================================== */

  /** Descarga todos los eventos en agendaweb-eventos.json con sangría de 2 espacios. */
  function exportarEventosJSON() {
    const contenido = JSON.stringify(estado.eventos, null, 2);
    const archivo = new Blob([contenido], {
      type: 'application/json;charset=utf-8',
    });
    const urlTemporal = window.URL.createObjectURL(archivo);

    const enlace = document.createElement('a');
    enlace.href = urlTemporal;
    enlace.download = 'agendaweb-eventos.json';
    document.body.appendChild(enlace);
    enlace.click();
    document.body.removeChild(enlace);

    window.URL.revokeObjectURL(urlTemporal);
    mostrarMensajeEstado(
      `Se descargó "agendaweb-eventos.json" (${formatearContador(estado.eventos.length, false)}).`,
      'exito'
    );
  }

  /** Lee, valida y pide confirmación antes de reemplazar los eventos con un archivo JSON. */
  async function manejarImportacionJSON(eventoDOM) {
    const archivo = eventoDOM.target.files && eventoDOM.target.files[0];
    // Reiniciamos el input para permitir volver a elegir el mismo archivo después
    dom.inputImportar.value = '';

    if (!archivo) {
      return;
    }

    ocultarMensajeEstado();

    let textoArchivo = '';
    try {
      textoArchivo = await archivo.text();
    } catch (_error) {
      mostrarMensajeEstado(
        'No se pudo leer el archivo seleccionado. Tus eventos actuales no cambiaron.',
        'peligro'
      );
      return;
    }

    let datos = null;
    try {
      datos = JSON.parse(textoArchivo);
    } catch (_error) {
      mostrarMensajeEstado(
        'El archivo seleccionado no es un JSON válido. Tus eventos actuales no cambiaron.',
        'peligro'
      );
      return;
    }

    const revision = validarArregloEventos(datos);
    if (!revision.valido) {
      mostrarMensajeEstado(
        `Archivo inválido: ${revision.error} Tus eventos actuales no cambiaron.`,
        'peligro'
      );
      return;
    }

    // Normalizamos los campos de cada objeto para garantizar la estructura exacta
    const eventosImportados = datos.map(function (item) {
      return {
        id: item.id,
        titulo: item.titulo.trim(),
        fecha: item.fecha,
        hora: item.hora,
        categoria: item.categoria,
        descripcion: item.descripcion,
        creadoEn: item.creadoEn,
      };
    });

    const cantidadNueva = eventosImportados.length;
    const etiquetaNuevos =
      cantidadNueva === 1 ? '1 evento' : `${cantidadNueva} eventos`;
    const etiquetaActuales =
      estado.eventos.length === 1
        ? '1 evento actual'
        : `${estado.eventos.length} eventos actuales`;

    abrirConfirmacion({
      titulo: 'Reemplazar eventos con archivo JSON',
      mensaje: `El archivo es válido y contiene ${etiquetaNuevos}. Si continúas, se reemplazarán tus ${etiquetaActuales}. ¿Deseas continuar?`,
      textoConfirmar: 'Sí, reemplazar',
      alConfirmar: function () {
        if (!guardarEventos(eventosImportados)) {
          return;
        }
        estado.eventos = eventosImportados;
        estado.almacenamientoDanado = false;
        ocultarAvisoCorrupto();
        cancelarEdicion();
        renderizarTablero();
        mostrarMensajeEstado(
          `Importación completada: se cargaron ${etiquetaNuevos}.`,
          'exito'
        );
      },
    });
  }

  /* ========================================================================
     8. BUSCADOR EN VIVO (DEBOUNCE 300 MS) Y REGISTRO DE EVENTOS DOM
     ======================================================================== */

  function registrarManejadores() {
    // Formulario
    dom.formulario.addEventListener('submit', manejarEnvioFormulario);
    dom.btnCancelar.addEventListener('click', cancelarEdicion);

    // Contadores de caracteres y limpieza de error al corregir
    dom.campoTitulo.addEventListener('input', function () {
      actualizarContadoresCaracteres();
      if (dom.errorTitulo.textContent) {
        establecerErrorCampo(dom.campoTitulo, dom.errorTitulo, '');
      }
    });

    dom.campoFecha.addEventListener('input', function () {
      if (dom.errorFecha.textContent) {
        establecerErrorCampo(dom.campoFecha, dom.errorFecha, '');
      }
    });

    dom.campoHora.addEventListener('input', function () {
      if (dom.errorHora.textContent) {
        establecerErrorCampo(dom.campoHora, dom.errorHora, '');
      }
    });

    dom.campoCategoria.addEventListener('change', function () {
      if (dom.errorCategoria.textContent) {
        establecerErrorCampo(dom.campoCategoria, dom.errorCategoria, '');
      }
    });

    dom.campoDescripcion.addEventListener('input', function () {
      actualizarContadoresCaracteres();
      if (dom.errorDescripcion.textContent) {
        establecerErrorCampo(dom.campoDescripcion, dom.errorDescripcion, '');
      }
    });

    // Buscador en vivo con espera de 300 ms después de la última tecla
    dom.filtroTexto.addEventListener('input', function () {
      window.clearTimeout(estado.temporizadorBusqueda);
      estado.temporizadorBusqueda = window.setTimeout(function () {
        estado.filtroTexto = dom.filtroTexto.value;
        renderizarTablero();
      }, RETRASO_BUSQUEDA_MS);
    });

    dom.filtroCategoria.addEventListener('change', function () {
      estado.filtroCategoria = dom.filtroCategoria.value;
      renderizarTablero();
    });

    dom.btnLimpiarFiltros.addEventListener('click', function () {
      window.clearTimeout(estado.temporizadorBusqueda);
      dom.filtroTexto.value = '';
      dom.filtroCategoria.value = '';
      estado.filtroTexto = '';
      estado.filtroCategoria = '';
      renderizarTablero();
      dom.filtroTexto.focus();
    });

    // Exportar / Importar JSON
    dom.btnExportar.addEventListener('click', exportarEventosJSON);
    dom.btnImportar.addEventListener('click', function () {
      dom.inputImportar.click();
    });
    dom.inputImportar.addEventListener('change', manejarImportacionJSON);

    // Avisos y recuperación de localStorage dañado
    dom.btnCerrarEstado.addEventListener('click', ocultarMensajeEstado);
    dom.btnReiniciarStorage.addEventListener('click', function () {
      abrirConfirmacion({
        titulo: 'Reiniciar almacenamiento local',
        mensaje:
          'Se eliminará el contenido dañado guardado en "agendaweb.eventos" y la agenda quedará vacía. ¿Deseas continuar?',
        textoConfirmar: 'Sí, reiniciar',
        alConfirmar: function () {
          if (!guardarEventos([])) {
            return;
          }
          estado.eventos = [];
          estado.almacenamientoDanado = false;
          ocultarAvisoCorrupto();
          renderizarTablero();
          mostrarMensajeEstado(
            'Almacenamiento reiniciado correctamente.',
            'exito'
          );
        },
      });
    });

    // Modal de confirmación
    dom.modalBtnCancelar.addEventListener('click', cerrarConfirmacion);
    dom.modalBtnConfirmar.addEventListener('click', function () {
      const accion = estado.accionPendienteModal;
      cerrarConfirmacion();
      if (typeof accion === 'function') {
        accion();
      }
    });
    dom.modal.addEventListener('cancel', function (eventoDOM) {
      eventoDOM.preventDefault();
      cerrarConfirmacion();
    });
  }

  /* ========================================================================
     9. INICIALIZACIÓN DE LA APLICACIÓN
     ======================================================================== */

  function iniciar() {
    registrarManejadores();
    actualizarContadoresCaracteres();

    const lectura = cargarEventos();
    if (lectura.ok) {
      estado.eventos = lectura.eventos;
      estado.almacenamientoDanado = false;
      ocultarAvisoCorrupto();
    } else {
      estado.eventos = [];
      estado.almacenamientoDanado = true;
      mostrarAvisoCorrupto(lectura.motivo);
    }

    renderizarTablero();
  }

  iniciar();
})();
