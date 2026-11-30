import { useState, useEffect, useMemo } from 'react';
import {
  Calculator,
  Trash2,
  Plus,
  Copy,
  Check,
  Printer,
  Lock
} from 'lucide-react';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import TopHeader from '../TopHeader/TopHeader';
import styles from './Cotizador.module.scss';

const DEFAULT_MATERIALS = [
  { id: '1', nombre: 'Tubo Estructural 2x1', categoria: 'Estructura', precio_unitario: 4.0, unidad_medida: 'm' },
  { id: '2', nombre: 'Tubo Estructural 1x1', categoria: 'Estructura', precio_unitario: 2.5, unidad_medida: 'm' },
  { id: '3', nombre: 'Lona Tensada (Backlight)', categoria: 'Impresión', precio_unitario: 8.0, unidad_medida: 'm2' },
  { id: '4', nombre: 'Lona Frontlight', categoria: 'Impresión', precio_unitario: 6.0, unidad_medida: 'm2' },
  { id: '5', nombre: 'Vinil Autoadhesivo', categoria: 'Impresión', precio_unitario: 5.0, unidad_medida: 'm2' },
  { id: '6', nombre: 'Acrílico 3mm', categoria: 'Materiales', precio_unitario: 35.0, unidad_medida: 'm2' },
  { id: '7', nombre: 'Luces LED (Módulos)', categoria: 'Iluminación', precio_unitario: 3.5, unidad_medida: 'm' },
  { id: '8', nombre: 'Pintura / Acabados', categoria: 'Acabados', precio_unitario: 15.0, unidad_medida: 'galón' },
  { id: '9', nombre: 'Electrodos e Insumos', categoria: 'Insumos', precio_unitario: 4.0, unidad_medida: 'kg' },
  { id: '10', nombre: 'Mano de Obra', categoria: 'Servicios', precio_unitario: 20.0, unidad_medida: 'día' },
  { id: '11', nombre: 'Flete / Instalación', categoria: 'Servicios', precio_unitario: 40.0, unidad_medida: 'global' }
];

const WORK_TYPES = [
  'Valla Publicitaria',
  'Letras Corpóreas Iluminadas',
  'Caja de Luz / Letrero',
  'Impresión Lona / Pendón',
  'Rotulación en Vinil'
];

const fmtUSD = (val) =>
  `$${(Number(val) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function Cotizador() {
  const { session } = useAuth();
  const [materialesDb, setMaterialesDb] = useState(DEFAULT_MATERIALS);
  const [cargando, setCargando] = useState(true);

  const [cliente, setCliente] = useState('');
  const [tipoTrabajo, setTipoTrabajo] = useState(WORK_TYPES[0]);
  const [ancho, setAncho] = useState('');
  const [alto, setAlto] = useState('');

  const [items, setItems] = useState([]);
  const [margenPct, setMargenPct] = useState(30);
  const [incluirIva, setIncluirIva] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let mounted = true;
    async function fetchMateriales() {
      try {
        const { data } = await supabase.from('materiales').select('*').order('categoria');
        if (mounted && data && data.length > 0) {
          setMaterialesDb(data);
        }
      } finally {
        if (mounted) setCargando(false);
      }
    }
    fetchMateriales();
    return () => { mounted = false; };
  }, []);

  const area = useMemo(() => {
    const a = parseFloat(ancho) || 0;
    const h = parseFloat(alto) || 0;
    return a > 0 && h > 0 ? a * h : 0;
  }, [ancho, alto]);

  const perimetro = useMemo(() => {
    const a = parseFloat(ancho) || 0;
    const h = parseFloat(alto) || 0;
    return a > 0 && h > 0 ? (a + h) * 2 : 0;
  }, [ancho, alto]);

  const handleCalcularPrevia = (e) => {
    e.preventDefault();
    if (area <= 0) return;

    const findMat = (kw) =>
      materialesDb.find((m) => m.nombre.toLowerCase().includes(kw)) ||
      DEFAULT_MATERIALS.find((m) => m.nombre.toLowerCase().includes(kw));

    const lista = [];
    const add = (kw, qty) => {
      const mat = findMat(kw);
      if (!mat) return;
      lista.push({
        id: `${Date.now()}_${Math.random()}`,
        nombre: mat.nombre,
        precio_unitario: Number(mat.precio_unitario) || 0,
        cantidad: Math.max(0.5, Math.ceil(qty * 10) / 10),
        unidad_medida: mat.unidad_medida || 'und'
      });
    };

    if (tipoTrabajo === 'Valla Publicitaria') {
      add('tubo estructural 2x1', perimetro * 1.5);
      add('tubo estructural 1x1', area * 2);
      add('lona front', area * 1.1);
      add('electrodo', Math.max(1, area * 0.2));
      add('pintura', Math.max(1, area / 20));
      add('mano de obra', Math.max(2, area / 10));
      add('flete', 1);
    } else if (tipoTrabajo === 'Letras Corpóreas Iluminadas') {
      add('acrílico', area * 1.4);
      add('led', perimetro * 3);
      add('vinil', area);
      add('mano de obra', Math.max(3, area / 5));
      add('flete', 1);
    } else if (tipoTrabajo === 'Caja de Luz / Letrero') {
      add('tubo estructural 1x1', perimetro * 2);
      add('backlight', area * 1.1);
      add('led', area * 4);
      add('mano de obra', Math.max(2, area / 6));
      add('flete', 1);
    } else if (tipoTrabajo === 'Impresión Lona / Pendón') {
      add('lona front', area * 1.05);
      add('mano de obra', 0.5);
    } else if (tipoTrabajo === 'Rotulación en Vinil') {
      add('vinil', area * 1.15);
      add('mano de obra', Math.max(1, area / 6));
    }

    setItems(lista);
  };

  const handleAddEmptyItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `${Date.now()}_${Math.random()}`,
        nombre: 'Material o servicio adicional',
        precio_unitario: 0,
        cantidad: 1,
        unidad_medida: 'und'
      }
    ]);
  };

  const handleUpdateItem = (id, field, value) => {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, [field]: value } : item)));
  };

  const handleDeleteItem = (id) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const totals = useMemo(() => {
    const costoBase = items.reduce(
      (acc, m) => acc + (parseFloat(m.precio_unitario) || 0) * (parseFloat(m.cantidad) || 0),
      0
    );
    const conMargen = costoBase * (1 + margenPct / 100);
    const iva = incluirIva ? conMargen * 0.16 : 0;
    const total = conMargen + iva;
    return { costoBase, conMargen, iva, total };
  }, [items, margenPct, incluirIva]);

  const handleCopyWhatsApp = async () => {
    const medidasStr = ancho && alto ? `${ancho}m × ${alto}m (${area.toFixed(2)} m²)` : '';
    const text = [
      `*Presupuesto Estimado — Global's*`,
      cliente.trim() ? `Cliente: ${cliente.trim()}` : null,
      `Trabajo: ${tipoTrabajo}${medidasStr ? ` (${medidasStr})` : ''}`,
      ``,
      `Subtotal: ${fmtUSD(totals.conMargen)}`,
      incluirIva ? `IVA (16%): ${fmtUSD(totals.iva)}` : null,
      `*Total Estimado: ${fmtUSD(totals.total)} USD*`,
      ``,
      `_Presupuesto referencial sujeto a validación técnica final._`
    ]
      .filter((line) => line !== null)
      .join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt('Copia este resumen:', text);
    }
  };

  return (
    <div className={styles.page}>
      <TopHeader session={session} currentView="cotizador" />

      <main className={styles.main}>
        <div className={styles.topBar}>
          <h1>
            <Calculator size={22} color="#F29718" />
            <span>Cotizador Rápido</span>
          </h1>
          <span className={styles.previewTag}>Versión Adelanto</span>
        </div>

        <div className={styles.grid}>
          {/* Panel izquierdo: datos y medidas */}
          <section className={styles.panel}>
            <div className={styles.panelHead}>
              <h2>Datos del trabajo</h2>
            </div>

            <form className={styles.form} onSubmit={handleCalcularPrevia}>
              <div className={styles.field}>
                <label>Cliente o empresa (opcional)</label>
                <input
                  type="text"
                  value={cliente}
                  onChange={(e) => setCliente(e.target.value)}
                  placeholder="Ej: Bodegón Central"
                />
              </div>

              <div className={styles.field}>
                <label>Tipo de trabajo</label>
                <select value={tipoTrabajo} onChange={(e) => setTipoTrabajo(e.target.value)}>
                  {WORK_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>

              <div className={styles.row2}>
                <div className={styles.field}>
                  <label>Ancho (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.1"
                    required
                    placeholder="Ej: 3"
                    value={ancho}
                    onChange={(e) => setAncho(e.target.value)}
                  />
                </div>
                <div className={styles.field}>
                  <label>Alto (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.1"
                    required
                    placeholder="Ej: 2"
                    value={alto}
                    onChange={(e) => setAlto(e.target.value)}
                  />
                </div>
              </div>

              {area > 0 && (
                <div className={styles.measureStrip}>
                  <span>Área: <strong>{area.toFixed(2)} m²</strong></span>
                  <span>Perímetro: <strong>{perimetro.toFixed(2)} m</strong></span>
                </div>
              )}

              <button type="submit" className={styles.btnPrimary} disabled={cargando}>
                <Calculator size={17} />
                <span>{cargando ? 'Cargando...' : 'Calcular materiales'}</span>
              </button>
            </form>
          </section>

          {/* Panel derecho: desglose editable y resumen */}
          <section className={styles.panel}>
            <div className={styles.panelHead}>
              <h2>Desglose estimado</h2>
              <button type="button" className={styles.btnAddLine} onClick={handleAddEmptyItem}>
                <Plus size={14} /> Agregar ítem
              </button>
            </div>

            {items.length === 0 ? (
              <div className={styles.emptyBox}>
                Ingresa las medidas a la izquierda y pulsa <strong>Calcular materiales</strong> para generar el estimado en USD.
              </div>
            ) : (
              <>
                <div className={styles.materialList}>
                  {items.map((m) => {
                    const lineTotal = (parseFloat(m.precio_unitario) || 0) * (parseFloat(m.cantidad) || 0);
                    return (
                      <div key={m.id} className={styles.materialItem}>
                        <div className={styles.itemTop}>
                          <input
                            type="text"
                            className={styles.nameInput}
                            value={m.nombre}
                            onChange={(e) => handleUpdateItem(m.id, 'nombre', e.target.value)}
                          />
                          <button
                            type="button"
                            className={styles.deleteBtn}
                            onClick={() => handleDeleteItem(m.id)}
                            title="Eliminar"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>

                        <div className={styles.itemBottom}>
                          <div className={styles.numGroup}>
                            <span>$</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={m.precio_unitario}
                              onChange={(e) => handleUpdateItem(m.id, 'precio_unitario', e.target.value)}
                            />
                            <span>/ {m.unidad_medida}</span>
                          </div>

                          <div className={styles.numGroup}>
                            <span>Cant:</span>
                            <input
                              type="number"
                              step="0.1"
                              min="0"
                              value={m.cantidad}
                              onChange={(e) => handleUpdateItem(m.id, 'cantidad', e.target.value)}
                            />
                          </div>

                          <span className={styles.lineSubtotal}>{fmtUSD(lineTotal)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className={styles.controlsBar}>
                  <div className={styles.marginGroup}>
                    <span>Margen:</span>
                    {[25, 30, 40, 50].map((pct) => (
                      <button
                        type="button"
                        key={pct}
                        className={`${styles.pill} ${margenPct === pct ? styles.activePill : ''}`}
                        onClick={() => setMargenPct(pct)}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>

                  <label className={styles.ivaToggle}>
                    <input
                      type="checkbox"
                      checked={incluirIva}
                      onChange={(e) => setIncluirIva(e.target.checked)}
                    />
                    <span>Incluir IVA (16%)</span>
                  </label>
                </div>

                <div className={styles.summaryBox}>
                  <div className={styles.summaryRow}>
                    <span>Costo base de materiales</span>
                    <span>{fmtUSD(totals.costoBase)}</span>
                  </div>
                  <div className={styles.summaryRow}>
                    <span>Subtotal (inc. {margenPct}% margen)</span>
                    <span>{fmtUSD(totals.conMargen)}</span>
                  </div>
                  {incluirIva && (
                    <div className={styles.summaryRow}>
                      <span>IVA (16%)</span>
                      <span>{fmtUSD(totals.iva)}</span>
                    </div>
                  )}
                  <div className={styles.summaryTotal}>
                    <span>Total estimado</span>
                    <strong>{fmtUSD(totals.total)}</strong>
                  </div>

                  <div className={styles.summaryActions}>
                    <button type="button" className={styles.btnCopy} onClick={handleCopyWhatsApp}>
                      {copied ? <Check size={16} /> : <Copy size={16} />}
                      <span>{copied ? 'Copiado para WhatsApp' : 'Copiar para WhatsApp'}</span>
                    </button>
                    <button type="button" className={styles.btnPrint} onClick={() => window.print()}>
                      <Printer size={16} />
                      <span>Imprimir</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>

        {/* Gancho comercial Fase II */}
        <section className={styles.phase2Card}>
          <div className={styles.phase2Head}>
            <h3>
              <Lock size={15} color="#64748b" />
              <span>Módulo Cotizador Completo (Fase II)</span>
            </h3>
            <span>Disponible bajo activación</span>
          </div>

          <div className={styles.phase2Grid}>
            <div className={styles.lockedItem}>
              <Lock size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
              <div>
                <strong>Tarifario maestro</strong>
                Lista de precios editable por proveedor y merma real.
              </div>
            </div>
            <div className={styles.lockedItem}>
              <Lock size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
              <div>
                <strong>Tasa BCV en vivo</strong>
                Conversión automática USD / Bs al día.
              </div>
            </div>
            <div className={styles.lockedItem}>
              <Lock size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
              <div>
                <strong>PDF corporativo</strong>
                Membrete, correlativo, firma e historial en nube.
              </div>
            </div>
            <div className={styles.lockedItem}>
              <Lock size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
              <div>
                <strong>Envío y conversión</strong>
                Envío directo por WhatsApp y pase al Tablero al aprobar.
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
