
/* ===== Tokens de la API (Tu perfil): los usa un agente para trabajar en tu nombre ===== */
const ALCANCES_TOKEN = [
  { id: 'horas,tarjetas', nombre: 'Horas y tarjetas' }, { id: 'horas', nombre: 'Solo horas' },
  { id: 'tarjetas', nombre: 'Solo tarjetas' }, { id: '', nombre: 'Solo lectura' },
];
const nombreAlcance = l => (ALCANCES_TOKEN.find(x => x.id === [...(l || [])].sort().join(',')) || {}).nombre || '';
function BloqueTokens() {
  const [lista, setLista] = useState(null);
  const [falla, setFalla] = useState(false);
  const [nombre, setNombre] = useState('');
  const [alcance, setAlcance] = useState('horas,tarjetas');
  const [nuevo, setNuevo] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [revocando, setRevocando] = useState(null);
  const cargar = async () => {
    const { data, error } = await web.cliente.from('api_tokens').select('id,nombre,final,alcances,creado,ultimo_uso').is('revocado', null).order('creado');
    setFalla(!!error);
    if (!error) setLista(data);
  };
  useEffect(() => { cargar(); }, []);
  const crear = async () => {
    if (!nombre.trim() || enviando) return;
    setEnviando(true);
    const { data, error } = await web.cliente.rpc('api_token_crear', { p_nombre: nombre.trim(), p_alcances: alcance ? alcance.split(',') : [] });
    setEnviando(false);
    if (error) { avisar(error.code === 'P0001' ? error.message : 'No se pudo crear el token. Probá de nuevo.', 'error'); return; }
    setNuevo(data.token); setNombre(''); cargar();
  };
  const revocar = async t => {
    const { error } = await web.cliente.rpc('api_token_revocar', { p_id: t.id });
    setRevocando(null);
    if (error) { avisar('No se pudo revocar el token. Probá de nuevo.', 'error'); return; }
    avisar(`Revocaste «${t.nombre}»: ya no sirve.`); cargar();
  };
  const copiar = async () => { try { await navigator.clipboard.writeText(nuevo); avisar('Copiaste el token.'); } catch (_) { avisar('No se pudo copiar: seleccionalo y copialo a mano.', 'error'); } };
  return html`<section class="seccion tokens-api">
    <h3>Tokens de la API</h3>
    <p class="tenue">Un agente con tu token carga horas y edita tarjetas en tu nombre. No lo compartas: vale hasta que lo revoques.</p>
    ${falla ? html`<p class="tenue">Los tokens todavía no están disponibles: falta correr supabase/api.sql.</p>` : html`
    ${nuevo && html`<div class="mensaje ok"><p><strong>Copialo ahora: no se vuelve a mostrar.</strong></p><code class="token-nuevo">${nuevo}</code>
      <div class="fila"><button class="btn btn-chico" onClick=${copiar}><${Icono} n="copiar" t=${14} />Copiar</button><button class="btn btn-fantasma btn-chico" onClick=${() => setNuevo(null)}>Ya lo guardé</button></div></div>`}
    ${lista && lista.length > 0 && html`<ul class="lista-simple">${lista.map(t => html`<li key=${t.id}>
      <span class="crece"><strong>${t.nombre}</strong> <span class="mono tenue">…${t.final}</span><br /><span class="tenue">${nombreAlcance(t.alcances)} · ${t.ultimo_uso ? 'último uso ' + momento(t.ultimo_uso) : 'sin usar'}</span></span>
      ${revocando === t.id
        ? html`<button class="btn btn-peligro btn-chico" onClick=${() => revocar(t)}>Revocar</button><button class="btn btn-fantasma btn-chico" onClick=${() => setRevocando(null)}>Cancelar</button>`
        : html`<button class="btn-link" onClick=${() => setRevocando(t.id)}>Revocar</button>`}
    </li>`)}</ul>`}
    <div class="agregar-item">
      <input class="entrada" id="tok-nombre" type="text" maxlength="60" aria-label="Nombre del token" placeholder="Ej.: Claude en mi compu" value=${nombre} onInput=${e => setNombre(e.target.value)}
        onKeyDown=${e => { if (e.key === 'Enter') { e.preventDefault(); crear(); } }} />
      <select class="entrada" id="tok-alcance" style="width:auto" aria-label="Qué puede hacer" value=${alcance} onChange=${e => setAlcance(e.target.value)}>${ALCANCES_TOKEN.map(x => html`<option value=${x.id}>${x.nombre}</option>`)}</select>
      <button class="btn btn-chico" disabled=${!nombre.trim() || enviando} onClick=${crear}>Crear token</button>
    </div>`}
  </section>`;
}
