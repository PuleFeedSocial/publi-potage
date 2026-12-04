        function badgeClass(accion) {
            const a = (accion || '').toLowerCase();
            if (a === 'registro') return 'accion-registro';
            if (a.includes('creaci')) return 'accion-creacion';
            if (a.includes('edici') || a.includes('cambio')) return 'accion-edicion';
            if (a.includes('elimin')) return 'accion-eliminacion';
            if (a.includes('sesi') || a.includes('inicio')) return 'accion-sesion';
            if (a.includes('import') || a.includes('csv')) return 'accion-csv';
            return '';
        }

        let _lastLogsSnapshot = '';
        let logsData = [];

        function fechaLocal(fechaStr) {
            if (!fechaStr) return '';
            try {
                return new Date(fechaStr).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
            } catch (e) {
                return '';
            }
        }

        function categoriaAccion(accion) {
            const a = (accion || '').toLowerCase();
            if (a === 'registro') return 'Registro';
            if (a.includes('visita')) return 'Visitas';
            if (a.includes('sesi') || a.includes('inicio')) return 'Sesión';
            if (a.includes('creaci')) return 'Creación';
            if (a.includes('edici') || a.includes('cambio') || a.includes('sincroniz')) {
                if (a.includes('publicaci')) return 'Edición Publicaciones';
                if (a.includes('grupo')) return 'Edición Grupos';
                if (a.includes('zona')) return 'Edición Zonas';
                if (a.includes('sucursal')) return 'Edición Sucursales';
                if (a.includes('informe')) return 'Edición Informes';
                if (a.includes('usuario') || a.includes('miembro')) return 'Edición Usuarios';
                if (a.includes('rol') || a.includes('permiso')) return 'Edición Roles/Permisos';
                if (a.includes('calendario') || a.includes('serie')) return 'Edición Calendario';
                return 'Edición / Cambios';
            }
            if (a.includes('elimin')) return 'Eliminación';
            if (a.includes('import')) return 'Importación';
            if (a.includes('sincroniz')) return 'Sincronización';
            if (a.includes('permisos')) return 'Permisos';
            return 'Otras';
        }

        function saveLogsFilters() {
            localStorage.setItem('logsFilterUsuario', document.getElementById('logs-filter-usuario').value);
            localStorage.setItem('logsFilterTipo', document.getElementById('logs-filter-tipo').value);
            localStorage.setItem('logsDesde', document.getElementById('logs-desde').value);
            localStorage.setItem('logsHasta', document.getElementById('logs-hasta').value);
        }

        function restoreLogsFilters() {
            const selU = document.getElementById('logs-filter-usuario');
            const selT = document.getElementById('logs-filter-tipo');
            const d = document.getElementById('logs-desde');
            const h = document.getElementById('logs-hasta');
            const vU = localStorage.getItem('logsFilterUsuario');
            const vT = localStorage.getItem('logsFilterTipo');
            if (selU && vU) selU.value = vU;
            if (selT && vT) selT.value = vT;
            if (d && localStorage.getItem('logsDesde')) d.value = localStorage.getItem('logsDesde');
            if (h && localStorage.getItem('logsHasta')) h.value = localStorage.getItem('logsHasta');
        }

        function clearLogsFilters() {
            document.getElementById('logs-filter-usuario').value = '';
            document.getElementById('logs-filter-tipo').value = '';
            document.getElementById('logs-desde').value = '';
            document.getElementById('logs-hasta').value = '';
            document.getElementById('logs-buscar').value = '';
            saveLogsFilters();
            renderLogs();
        }

        function setLogsUserOptions() {
            const sel = document.getElementById('logs-filter-usuario');
            const current = sel.value;
            const emails = [...new Set(logsData.map(l => l.email).filter(Boolean))].sort();
            sel.innerHTML = '<option value="">Todos los usuarios</option>';
            emails.forEach(e => {
                const o = document.createElement('option');
                o.value = e;
                o.textContent = e;
                sel.appendChild(o);
            });
            sel.value = current;
        }

        const pageLoad = (task, message) => (typeof PageLoader !== 'undefined' ? PageLoader.track(task, message) : Promise.resolve().then(task));
        function loadLogs(silent) {
            const tbody = document.getElementById('logs-tbody');
            if (!silent) tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted">Cargando...</td></tr>';
            const load = () => authFetch(API_BASE + '/api/logs', { signal: AbortSignal.timeout(20000) })
                .then(r => r.json().then(b => ({ status: r.status, body: b })))
                .then(({ status, body }) => {
                    if (status !== 200) {
                        if (!silent) tbody.innerHTML = '<tr><td colspan="4" class="text-center text-danger">' + (body.error || 'Error') + '</td></tr>';
                        return;
                    }
                    const logs = Array.isArray(body) ? body : (body.data || body.logs || []);
                    const snap = JSON.stringify(logs);
                    if (silent && snap === _lastLogsSnapshot) return;
                    _lastLogsSnapshot = snap;
                    logsData = logs;
                    setLogsUserOptions();
                    document.getElementById('data-source-badge-logs').innerHTML = '<i class="bi bi-database"></i> Logs · ' + logs.length + ' registros';
                    renderLogs(silent);
                })
                .catch(() => {
                    if (!silent) tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted">Error de conexión</td></tr>';
                });
            return silent ? load() : pageLoad(load, 'Cargando registros…');
        }

        // El historial se pagina igual que las tablas de administración: 20 filas
        // por página y botones para navegar entre páginas.
        const LOGS_PAGE_SIZE = 20;
        let _logsFiltered = [];
        let _logsPaginator = null;

        function getLogsPaginator() {
            if (!_logsPaginator && typeof createTablePaginator === 'function') {
                _logsPaginator = createTablePaginator('logs-tbody', {
                    pageSize: LOGS_PAGE_SIZE,
                    filterIds: ['logs-filter-usuario', 'logs-filter-tipo', 'logs-desde', 'logs-hasta', 'logs-buscar']
                });
            }
            return _logsPaginator;
        }

        function filterLogs() {
            const usuarioF = document.getElementById('logs-filter-usuario').value;
            const tipoF = document.getElementById('logs-filter-tipo').value;
            const desdeF = document.getElementById('logs-desde').value;
            const hastaF = document.getElementById('logs-hasta').value;
            const texto = (document.getElementById('logs-buscar').value || '').toLowerCase().trim();

            return logsData.filter(log => {
                if (usuarioF && (log.email || '') !== usuarioF) return false;
                if (tipoF && categoriaAccion(log.accion) !== tipoF) return false;
                const fd = fechaLocal(log.created_at);
                if (desdeF && fd < desdeF) return false;
                if (hastaF && fd > hastaF) return false;
                if (texto) {
                    const hay = (String(log.email || '') + ' ' + (log.accion || '') + ' ' + (log.detalle || '')).toLowerCase();
                    if (!hay.includes(texto)) return false;
                }
                return true;
            });
        }

        function crearFilaLog(log, indice) {
            const tr = document.createElement('tr');
            tr.className = 'log-entry';
            if (indice < LOGS_PAGE_SIZE) {
                tr.style.animation = 'fadeSlideUp 0.3s ease-out forwards';
                tr.style.animationDelay = (indice * 0.04) + 's';
            }
            const fecha = log.created_at ? new Date(log.created_at).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) : '—';
            const badge = badgeClass(log.accion);
            tr.innerHTML = `
                <td class="text-muted" style="white-space:nowrap">${fecha}</td>
                <td class="fw-medium">${escHtml(log.email || '—')}</td>
                <td><span class="badge-accion ${badge}">${escHtml(log.accion || '—')}</span></td>
                <td class="text-muted">${escHtml(log.detalle || '')}</td>
            `;
            return tr;
        }

        function renderLogs() {
            const tbody = document.getElementById('logs-tbody');
            if (!tbody) return;
            _logsFiltered = filterLogs();

            const contador = document.getElementById('logs-count');
            if (contador) {
                contador.innerText = _logsFiltered.length
                    + (_logsFiltered.length !== logsData.length ? ' de ' + logsData.length : '') + ' registros';
            }

            const vacio = !logsData.length
                ? '<tr><td colspan="4" class="text-center text-muted py-4">No hay registros de actividad.</td></tr>'
                : '<tr><td colspan="4" class="text-center text-muted py-4">Sin resultados para los filtros aplicados.</td></tr>';

            const paginador = getLogsPaginator();
            if (paginador) {
                paginador.render(_logsFiltered, crearFilaLog, vacio);
                return;
            }
            tbody.innerHTML = '';
            _logsFiltered.slice(0, LOGS_PAGE_SIZE).forEach((log, indice) => tbody.appendChild(crearFilaLog(log, indice)));
            if (!_logsFiltered.length) tbody.innerHTML = vacio;
        }

        // Jornadas laborales: se derivan de las tareas del calendario marcadas como
        // realizadas. No se crea un registro nuevo ni se duplica información.
        let _jornadasData = [];
        let _jornadasUsuarios = new Map();
        let _jornadaLogs = [];
        let _jornadaLogsPaginator = null;
        let _jornadasRequestId = 0;
        let _jornadaLogsRequestId = 0;
        let _jornadasCargadas = false;
        let _jornadasPaginator = null;
        const JORNADA_LOG_PAGE_SIZE = 20;

        function hoyArgentinaFront() {
            try {
                const partes = new Intl.DateTimeFormat('en-CA', {
                    timeZone: 'America/Argentina/Buenos_Aires',
                    year: 'numeric', month: '2-digit', day: '2-digit'
                }).formatToParts(new Date());
                const valor = tipo => partes.find(p => p.type === tipo)?.value;
                return `${valor('year')}-${valor('month')}-${valor('day')}`;
            } catch (e) {
                return new Date().toISOString().slice(0, 10);
            }
        }

        function rangoJornadas() {
            const selector = document.getElementById('jornadas-periodo');
            const periodo = selector ? selector.value : '30';
            if (periodo === 'all') return {};
            const hasta = hoyArgentinaFront();
            const [anio, mes, dia] = hasta.split('-').map(Number);
            const dt = new Date(Date.UTC(anio, mes - 1, dia));
            dt.setUTCDate(dt.getUTCDate() - ((periodo === '7' ? 7 : 30) - 1));
            return { desde: dt.toISOString().slice(0, 10), hasta };
        }

        function fechaJornadaLegible(fecha) {
            const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha || '');
            if (!m) return fecha || '—';
            const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
            return dt.toLocaleDateString('es-AR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
        }

        function fechaHoraJornada(valor) {
            if (!valor) return '';
            const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(valor);
            if (!m) return String(valor);
            return m[2] + ' · ' + fechaJornadaLegible(m[1]);
        }

        function inicialesJornada(nombre) {
            return String(nombre || '?').trim().split(/\s+/).slice(0, 2)
                .map(parte => parte.charAt(0)).join('').toUpperCase() || '?';
        }

        function horarioJornada(jornada) {
            if (jornada.hora_inicio && jornada.hora_fin) return jornada.hora_inicio + ' – ' + jornada.hora_fin;
            if (jornada.hora_inicio) return 'Desde ' + jornada.hora_inicio;
            return '';
        }

        function setJornadasUserOptions() {
            const selector = document.getElementById('jornadas-usuario');
            if (!selector) return;
            const actual = selector.value;
            selector.innerHTML = '<option value="">Todos los usuarios</option>';
            [..._jornadasUsuarios.entries()]
                .sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'es'))
                .forEach(([id, nombre]) => {
                    const option = document.createElement('option');
                    option.value = id;
                    option.textContent = nombre;
                    selector.appendChild(option);
                });
            selector.value = _jornadasUsuarios.has(actual) ? actual : '';
        }

        // El selector debe mostrar todos los usuarios, incluso los que todavía
        // no registraron ninguna jornada en el período elegido.
        function loadUsuariosJornadas() {
            return apiFetch('/api/auth/users').then(({ status, body }) => {
                if (status !== 200 || !Array.isArray(body)) return;
                _jornadasUsuarios.clear();
                body.forEach(usuario => {
                    if (usuario.id == null) return;
                    _jornadasUsuarios.set(
                        String(usuario.id),
                        usuario.name || usuario.email || ('Usuario ' + usuario.id)
                    );
                });
                setJornadasUserOptions();
            }).catch(() => {});
        }

        function getJornadasPaginator() {
            if (!_jornadasPaginator && typeof createTablePaginator === 'function') {
                _jornadasPaginator = createTablePaginator('jornadas-list', {
                    pageSize: 10,
                    filterIds: ['jornadas-periodo', 'jornadas-usuario']
                });
            }
            return _jornadasPaginator;
        }

        function crearTarjetaJornada(jornada, indice) {
            const nombre = jornada.nombre || jornada.email || 'Usuario sin nombre';
            const cantidad = jornada.tareas_count || (jornada.tareas || []).length || 0;
            const horario = horarioJornada(jornada);
            const tareas = (jornada.tareas || []).map(tarea => {
                const hora = tarea.hora
                    ? `<span class="jornada-task-time">${escHtml(tarea.hora)}${tarea.hora_fin ? ' – ' + escHtml(tarea.hora_fin) : ''}</span>`
                    : '';
                const por = tarea.realizado_por
                    ? `<span class="jornada-task-by">Marcada por ${escHtml(tarea.realizado_por)}</span>`
                    : '';
                return `<li><span class="jornada-task-title">${escHtml(tarea.titulo || 'Tarea')}</span>${hora}${por}</li>`;
            }).join('');

            const articulo = document.createElement('article');
            articulo.className = 'jornada-card';
            articulo.innerHTML = `
                <div class="jornada-card-main">
                    <div class="jornada-avatar" aria-hidden="true">${escHtml(inicialesJornada(nombre))}</div>
                    <div class="jornada-card-body">
                        <div class="jornada-usuario">Usuario <strong>${escHtml(nombre)}</strong></div>
                        ${jornada.email ? `<div class="jornada-email">${escHtml(jornada.email)}</div>` : ''}
                        <div class="jornada-estado">
                            <i class="bi bi-check2-circle" aria-hidden="true"></i> Trabajó y marcó como realizada
                        </div>
                        <div class="jornada-meta">
                            <span><i class="bi bi-calendar-event" aria-hidden="true"></i> ${escHtml(fechaJornadaLegible(jornada.fecha))}</span>
                            <span><i class="bi bi-list-check" aria-hidden="true"></i> ${cantidad} ${cantidad === 1 ? 'tarea' : 'tareas'}</span>
                            ${horario ? `<span><i class="bi bi-clock" aria-hidden="true"></i> ${escHtml(horario)}</span>` : ''}
                            ${jornada.ultima_realizacion ? `<span><i class="bi bi-check2-circle" aria-hidden="true"></i> ${escHtml(fechaHoraJornada(jornada.ultima_realizacion))}</span>` : ''}
                            ${jornada.marcado_por ? `<span><i class="bi bi-person-check" aria-hidden="true"></i> Marcado por ${escHtml(jornada.marcado_por)}</span>` : ''}
                        </div>
                        ${tareas ? `<ul class="jornada-tasks">${tareas}</ul>` : ''}
                    </div>
                </div>
                <button type="button" class="btn btn-sm btn-action-primary jornada-ver-logs"
                    data-jornada-index="${Number(indice) || 0}"
                    aria-label="Ver logs de ${escHtml(nombre)} el ${escHtml(fechaJornadaLegible(jornada.fecha))}">
                    <i class="bi bi-journal-text me-1" aria-hidden="true"></i>Ver logs
                </button>`;
            return articulo;
        }

        function renderJornadas() {
            const lista = document.getElementById('jornadas-list');
            if (!lista) return;
            const vacio = '<div class="jornadas-empty"><i class="bi bi-clock-history" aria-hidden="true"></i> '
                + 'Todavía no hay jornadas registradas para los filtros seleccionados.</div>';
            const paginador = getJornadasPaginator();
            if (paginador) {
                paginador.render(
                    _jornadasData,
                    jornada => crearTarjetaJornada(jornada, _jornadasData.indexOf(jornada)),
                    vacio
                );
                return;
            }
            lista.innerHTML = '';
            if (!_jornadasData.length) {
                lista.innerHTML = vacio;
                return;
            }
            const fragmento = document.createDocumentFragment();
            _jornadasData.slice(0, 10).forEach((jornada, indice) => fragmento.appendChild(crearTarjetaJornada(jornada, indice)));
            lista.appendChild(fragmento);
        }

        function loadJornadas(silent) {
            const lista = document.getElementById('jornadas-list');
            if (!lista) return Promise.resolve();
            const requestId = ++_jornadasRequestId;
            _jornadasCargadas = true;
            if (!silent) lista.innerHTML = '<div class="jornadas-placeholder">Cargando jornadas…</div>';
            const { desde, hasta } = rangoJornadas();
            const selectorUsuario = document.getElementById('jornadas-usuario');
            const usuarioId = selectorUsuario ? selectorUsuario.value : '';
            const params = new URLSearchParams();
            if (desde) params.set('desde', desde);
            if (hasta) params.set('hasta', hasta);
            if (usuarioId) params.set('usuario_id', usuarioId);
            const query = params.toString();

            const load = () => apiFetch('/api/logs/jornadas' + (query ? '?' + query : ''))
                .then(({ status, body }) => {
                    if (requestId !== _jornadasRequestId) return;
                    if (status !== 200) {
                        if (!silent) {
                            lista.innerHTML = '<div class="jornadas-empty text-danger">'
                                + escHtml((body && body.error) || 'No se pudieron cargar las jornadas.') + '</div>';
                        }
                        return;
                    }
                    _jornadasData = Array.isArray(body) ? body : (body && body.data) || [];
                    // Si aún no llegó el listado de usuarios, al menos mostramos
                    // los que aparecen en las jornadas cargadas.
                    if (_jornadasUsuarios.size === 0) {
                        _jornadasData.forEach(jornada => {
                            if (jornada.usuario_id == null) return;
                            _jornadasUsuarios.set(
                                String(jornada.usuario_id),
                                jornada.nombre || jornada.email || ('Usuario ' + jornada.usuario_id)
                            );
                        });
                    }
                    setJornadasUserOptions();
                    renderJornadas();
                    const count = document.getElementById('jornadas-count');
                    if (count) {
                        const total = _jornadasData.length;
                        count.textContent = total + (total === 1 ? ' jornada' : ' jornadas')
                            + (body && body.truncado ? ' · histórico acotado' : '');
                    }
                })
                .catch(() => {
                    if (requestId !== _jornadasRequestId) return;
                    if (!silent) lista.innerHTML = '<div class="jornadas-empty text-danger">Error de conexión al cargar las jornadas.</div>';
                });
            return silent ? load() : pageLoad(load, 'Cargando jornadas…');
        }

        function getJornadaLogsPaginator() {
            if (!_jornadaLogsPaginator && typeof createTablePaginator === 'function') {
                _jornadaLogsPaginator = createTablePaginator('jornada-logs-tbody', { pageSize: JORNADA_LOG_PAGE_SIZE });
            }
            return _jornadaLogsPaginator;
        }

        function crearFilaLogJornada(log) {
            const tr = document.createElement('tr');
            const fecha = log.created_at
                ? new Date(log.created_at).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })
                : '—';
            tr.innerHTML = `
                <td class="jornada-log-fecha text-muted">${escHtml(fecha)}</td>
                <td class="fw-medium">${escHtml(log.email || '—')}</td>
                <td><span class="badge-accion ${badgeClass(log.accion)}">${escHtml(log.accion || '—')}</span></td>
                <td class="text-muted">${escHtml(log.detalle || '')}</td>`;
            return tr;
        }

        function abrirLogsJornada(jornada) {
            if (!jornada) return;
            const requestId = ++_jornadaLogsRequestId;
            const nombre = jornada.nombre || jornada.email || 'Usuario sin nombre';
            const fecha = jornada.fecha || '';
            const subtitulo = document.getElementById('jornada-logs-subtitle');
            if (subtitulo) subtitulo.textContent = nombre + ' · ' + fechaJornadaLegible(fecha);
            const resumen = document.getElementById('jornada-logs-summary');
            if (resumen) {
                const cantidad = jornada.tareas_count || (jornada.tareas || []).length || 0;
                resumen.innerHTML = `
                    <div class="jornada-logs-summary-grid">
                        <div><span>Usuario</span><strong>${escHtml(nombre)}</strong></div>
                        <div><span>Día</span><strong>${escHtml(fechaJornadaLegible(fecha))}</strong></div>
                        <div><span>Tareas realizadas</span><strong>${cantidad}</strong></div>
                        <div><span>Registros de log</span><strong id="jornada-logs-total">…</strong></div>
                    </div>`;
            }

            const loading = document.getElementById('jornada-logs-loading');
            const wrapper = document.getElementById('jornada-logs-table-wrapper');
            const tbody = document.getElementById('jornada-logs-tbody');
            if (loading) loading.hidden = false;
            if (wrapper) wrapper.hidden = true;
            if (tbody) tbody.innerHTML = '';
            _jornadaLogs = [];
            const paginador = getJornadaLogsPaginator();
            if (paginador) paginador.reset();

            const modal = document.getElementById('jornadaLogsModal');
            if (modal && typeof bootstrap !== 'undefined' && bootstrap.Modal) {
                bootstrap.Modal.getOrCreateInstance(modal).show();
            }

            const params = new URLSearchParams({ desde: fecha, hasta: fecha, limit: '50000' });
            if (jornada.email) params.set('email', jornada.email);
            if (jornada.usuario_id) params.set('user_id', String(jornada.usuario_id));
            return apiFetch('/api/logs?' + params.toString()).then(({ status, body }) => {
                if (requestId !== _jornadaLogsRequestId) return;
                if (loading) loading.hidden = true;
                const total = document.getElementById('jornada-logs-total');
                if (status !== 200) {
                    if (tbody) {
                        tbody.innerHTML = '<tr><td colspan="4" class="text-center text-danger">'
                            + escHtml((body && body.error) || 'No se pudieron cargar los logs.') + '</td></tr>';
                    }
                    if (wrapper) wrapper.hidden = false;
                    if (total) total.textContent = '—';
                    return;
                }
                _jornadaLogs = Array.isArray(body) ? body : (body && body.data) || [];
                if (total) total.textContent = String(_jornadaLogs.length);
                if (wrapper) wrapper.hidden = false;
                const vacio = '<tr><td colspan="4" class="text-center text-muted py-4">'
                    + 'No hay logs de este usuario para ese día.</td></tr>';
                if (paginador) {
                    paginador.render(_jornadaLogs, crearFilaLogJornada, vacio);
                    return;
                }
                if (tbody) {
                    tbody.innerHTML = '';
                    if (!_jornadaLogs.length) tbody.innerHTML = vacio;
                    else _jornadaLogs.slice(0, JORNADA_LOG_PAGE_SIZE).forEach(log => tbody.appendChild(crearFilaLogJornada(log)));
                }
            }).catch(() => {
                if (requestId !== _jornadaLogsRequestId) return;
                if (loading) loading.hidden = true;
                if (tbody) tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted">Error de conexión</td></tr>';
                if (wrapper) wrapper.hidden = false;
                const total = document.getElementById('jornada-logs-total');
                if (total) total.textContent = '—';
            });
        }

        document.addEventListener('DOMContentLoaded', () => {
            const session = getCurrentSession();
            if (!session) {
                window.location.href = '/pages/index.html';
                return;
            }
            const isAdmin = session.role === 'admin' || session.role === 'Admin';
            if (!isAdmin) {
                window.location.href = '/pages/dashboard.html';
                return;
            }
            const initials = session.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
            document.getElementById('display-avatar').innerText = initials;
            document.getElementById('display-user-name').innerText = session.name;
            document.getElementById('nav-avatar').innerText = initials;
            document.getElementById('nav-user-name').innerText = session.name.split(' ')[0];
            restoreLogsFilters();
            loadLogs();
            // Las jornadas se cargan aunque la sección esté cerrada: así el
            // contador exterior siempre muestra el total real.
            loadUsuariosJornadas();
            loadJornadas();
            setInterval(() => loadLogs(true), 30000);
            setInterval(() => loadJornadas(true), 60000);

            const listaJornadas = document.getElementById('jornadas-list');
            if (listaJornadas) {
                listaJornadas.addEventListener('click', event => {
                    const destino = event.target && event.target.closest ? event.target.closest('[data-jornada-index]') : null;
                    if (!destino) return;
                    const indice = Number(destino.getAttribute('data-jornada-index'));
                    if (Number.isInteger(indice)) abrirLogsJornada(_jornadasData[indice]);
                });
            }
        });
    
