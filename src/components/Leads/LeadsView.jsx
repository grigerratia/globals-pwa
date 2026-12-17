import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Plus,
  MessageCircle,
  ClipboardList,
  ListChecks,
  Briefcase,
  Check,
  Trash2,
  X
} from 'lucide-react';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import { canAccessTrabajos } from '../../config/roles';
import TopHeader from '../TopHeader/TopHeader';
import {
  fetchLeads,
  createManualLead,
  updateLead,
  deleteLead,
  convertLeadToLevantamiento,
  convertLeadToPendiente,
  convertLeadToProject
} from '../../services/leadsService';
import styles from './LeadsView.module.scss';

function formatLeadDateParts(iso) {
  if (!iso) return { date: '', time: '' };
  const d = new Date(iso);
  if (isNaN(d.getTime())) return { date: '', time: '' };
  const date = d.toLocaleDateString('es-VE', {
    day: 'numeric',
    month: 'short',
    timeZone: 'America/Caracas'
  });
  const time = d.toLocaleTimeString('es-VE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'America/Caracas'
  });
  return { date, time };
}

function buildWaLink(phone) {
  let digits = String(phone || '').replace(/[^0-9]/g, '');
  if (!digits) return null;
  if (digits.startsWith('0') && digits.length === 11) {
    digits = `58${digits.slice(1)}`;
  } else if (digits.length === 10 && digits.startsWith('4')) {
    digits = `58${digits}`;
  }
  return `https://wa.me/${digits}`;
}

export default function LeadsView() {
  const { session, profile } = useAuth();
  const navigate = useNavigate();
  const showTrabajos = canAccessTrabajos(profile?.rol);

  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('nuevo');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const [showNewForm, setShowNewForm] = useState(false);
  const [formTitulo, setFormTitulo] = useState('');
  const [formEmpresa, setFormEmpresa] = useState('');
  const [formNombre, setFormNombre] = useState('');
  const [formTelefono, setFormTelefono] = useState('');
  const [formNotas, setFormNotas] = useState('');
  const [savingNew, setSavingNew] = useState(false);

  const loadLeads = useCallback(async () => {
    try {
      const data = await fetchLeads();
      setLeads(data);
      setError('');
    } catch (err) {
      if (err?.message?.includes('leads')) {
        setError('Falta ejecutar supabase_leads.sql en Supabase para activar la sección de Leads.');
      } else {
        setError(err.message || 'No se pudieron cargar los leads.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    fetchLeads()
      .then((data) => {
        if (!mounted) return;
        setLeads(data);
        setError('');
      })
      .catch((err) => {
        if (!mounted) return;
        if (err?.message?.includes('leads')) {
          setError('Falta ejecutar supabase_leads.sql en Supabase para activar la sección de Leads.');
        } else {
          setError(err.message || 'No se pudieron cargar los leads.');
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    const channel = supabase
      .channel('leads_realtime_view')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, () => loadLeads())
      .subscribe();

    return () => {
      mounted = false;
      supabase.removeChannel(channel);
    };
  }, [loadLeads]);

  const showNotice = (text) => {
    setNotice(text);
    setTimeout(() => setNotice(''), 4000);
  };

  const handleCreateManual = async (e) => {
    e.preventDefault();
    if (!formTitulo.trim() || savingNew) return;
    setSavingNew(true);
    setError('');
    try {
      const created = await createManualLead({
        session,
        titulo: formTitulo,
        cliente_empresa: formEmpresa,
        cliente_nombre: formNombre,
        cliente_telefono: formTelefono,
        notas: formNotas
      });
      setLeads((prev) => [created, ...prev]);
      setFormTitulo('');
      setFormEmpresa('');
      setFormNombre('');
      setFormTelefono('');
      setFormNotas('');
      setShowNewForm(false);
      setTab('nuevo');
    } catch (err) {
      setError(err.message || 'No se pudo guardar el lead.');
    } finally {
      setSavingNew(false);
    }
  };

  const handleToLevantamiento = async (lead) => {
    setBusyId(lead.id);
    setError('');
    try {
      const { lead: updated } = await convertLeadToLevantamiento({ session, profile, lead });
      setLeads((prev) => prev.map((l) => (l.id === lead.id ? updated : l)));
      showNotice(`Levantamiento creado para ${lead.cliente_empresa || lead.titulo}.`);
    } catch (err) {
      setError(err.message || 'No se pudo crear el levantamiento.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToPendiente = async (lead) => {
    setBusyId(lead.id);
    setError('');
    try {
      const { lead: updated } = await convertLeadToPendiente({ session, profile, lead });
      setLeads((prev) => prev.map((l) => (l.id === lead.id ? updated : l)));
      showNotice('Pendiente de seguimiento creado para mañana.');
    } catch (err) {
      setError(err.message || 'No se pudo crear el pendiente.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToProject = async (lead) => {
    setBusyId(lead.id);
    setError('');
    try {
      const { lead: updated } = await convertLeadToProject({ session, lead });
      setLeads((prev) => prev.map((l) => (l.id === lead.id ? updated : l)));
      showNotice(`Trabajo creado para ${lead.cliente_empresa || lead.titulo}.`);
    } catch (err) {
      setError(err.message || 'No se pudo crear el trabajo.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSetEstado = async (lead, nextEstado) => {
    setBusyId(lead.id);
    try {
      const updated = await updateLead(lead.id, { estado: nextEstado });
      setLeads((prev) => prev.map((l) => (l.id === lead.id ? updated : l)));
    } catch (err) {
      setError(err.message || 'No se pudo actualizar el estado.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (lead) => {
    setConfirmDeleteId(null);
    const prev = leads;
    setLeads((items) => items.filter((l) => l.id !== lead.id));
    try {
      await deleteLead({ session, lead });
    } catch (err) {
      setLeads(prev);
      setError(err.message || 'No se pudo eliminar el lead.');
    }
  };

  const counts = useMemo(() => {
    let nuevo = 0;
    let contactado = 0;
    for (const l of leads) {
      if (l.estado === 'contactado') contactado += 1;
      else nuevo += 1;
    }
    return { nuevo, contactado };
  }, [leads]);

  const visibleLeads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return leads.filter((l) => {
      const isContactado = l.estado === 'contactado';
      if (tab === 'contactado' && !isContactado) return false;
      if (tab === 'nuevo' && isContactado) return false;
      if (!q) return true;
      const hay = `${l.titulo} ${l.cliente_empresa} ${l.cliente_nombre} ${l.cliente_telefono} ${l.notas}`.toLowerCase();
      return hay.includes(q);
    });
  }, [leads, tab, query]);

  return (
    <div className={styles.page}>
      <TopHeader session={session} currentView="leads" />

      <main className={styles.main}>
        <header className={styles.header}>
          <div className={styles.headerTop}>
            <h1>Leads</h1>
            <button
              type="button"
              className={styles.newBtn}
              onClick={() => setShowNewForm((v) => !v)}
            >
              {showNewForm ? <X size={15} /> : <Plus size={15} />}
              <span>{showNewForm ? 'Cerrar' : 'Nuevo lead'}</span>
            </button>
          </div>

          <div className={styles.toolbar}>
            <nav className={styles.tabs} aria-label="Filtrar leads">
              {[
                { key: 'nuevo', label: 'Nuevos' },
                { key: 'contactado', label: 'Contactados' }
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className={`${styles.tab} ${tab === t.key ? styles.activeTab : ''}`}
                  onClick={() => setTab(t.key)}
                >
                  {t.label} <span>{counts[t.key]}</span>
                </button>
              ))}
            </nav>

            <label className={styles.searchBox}>
              <Search size={15} />
              <input
                type="text"
                placeholder="Buscar..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </div>
        </header>

        {showNewForm && (
          <form className={styles.newForm} onSubmit={handleCreateManual}>
            <div className={styles.formGrid}>
              <input
                type="text"
                data-title-input="true"
                placeholder="Trabajo solicitado *"
                value={formTitulo}
                onChange={(e) => setFormTitulo(e.target.value)}
                required
              />
              <input
                type="text"
                placeholder="Empresa o negocio"
                value={formEmpresa}
                onChange={(e) => setFormEmpresa(e.target.value)}
              />
              <input
                type="text"
                placeholder="Nombre del contacto"
                value={formNombre}
                onChange={(e) => setFormNombre(e.target.value)}
              />
              <input
                type="tel"
                placeholder="Teléfono"
                value={formTelefono}
                onChange={(e) => setFormTelefono(e.target.value)}
              />
            </div>
            <div className={styles.formFoot}>
              <input
                type="text"
                placeholder="Detalles (medidas, material, notas)..."
                value={formNotas}
                onChange={(e) => setFormNotas(e.target.value)}
              />
              <button type="submit" className={styles.saveBtn} disabled={savingNew || !formTitulo.trim()}>
                {savingNew ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </form>
        )}

        {error && <p className={styles.errorMsg}>{error}</p>}
        {notice && <p className={styles.noticeMsg}>{notice}</p>}

        {loading ? (
          <div className={styles.loadingState}>
            <div className={styles.spinner} />
          </div>
        ) : visibleLeads.length === 0 ? (
          <p className={styles.emptyState}>Sin leads en esta vista.</p>
        ) : (
          <ul className={styles.list}>
            {visibleLeads.map((lead) => {
              const waUrl = buildWaLink(lead.cliente_telefono);
              const isBusy = busyId === lead.id;
              const isConfirmDel = confirmDeleteId === lead.id;
              const { date: leadDate, time: leadTime } = formatLeadDateParts(lead.created_at);

              return (
                <li key={lead.id} className={styles.item}>
                  <div className={styles.itemHead}>
                    <div className={styles.itemTitleBlock}>
                      <h2>{lead.titulo}</h2>
                      <div className={styles.meta}>
                        {lead.cliente_empresa && <span>{lead.cliente_empresa}</span>}
                        {lead.cliente_nombre && <span>{lead.cliente_nombre}</span>}
                        {lead.cliente_telefono && (
                          waUrl ? (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noreferrer"
                              className={styles.phoneLink}
                              title="Abrir chat en WhatsApp"
                            >
                              <MessageCircle size={13} />
                              {lead.cliente_telefono}
                            </a>
                          ) : (
                            <span>{lead.cliente_telefono}</span>
                          )
                        )}
                      </div>
                    </div>
                    {(leadDate || leadTime) && (
                      <div className={styles.dateBlock}>
                        <span className={styles.dateDay}>{leadDate}</span>
                        <span className={styles.dateTime}>{leadTime}</span>
                      </div>
                    )}
                  </div>

                  {lead.notas && <p className={styles.notes}>{lead.notas}</p>}

                  <div className={styles.actionsRow}>
                    <div className={styles.convertActions}>
                      {!lead.levantamiento_id ? (
                        <button
                          type="button"
                          className={styles.actionBtn}
                          onClick={() => handleToLevantamiento(lead)}
                          disabled={isBusy}
                        >
                          <ClipboardList size={14} />
                          <span>Levantamiento</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={styles.doneLink}
                          onClick={() => navigate('/levantamientos')}
                        >
                          <ClipboardList size={14} />
                          <span>Ver levantamiento</span>
                        </button>
                      )}

                      {!lead.pendiente_id ? (
                        <button
                          type="button"
                          className={styles.actionBtn}
                          onClick={() => handleToPendiente(lead)}
                          disabled={isBusy}
                        >
                          <ListChecks size={14} />
                          <span>Pendiente</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={styles.doneLink}
                          onClick={() => navigate('/pendientes')}
                        >
                          <ListChecks size={14} />
                          <span>Ver pendiente</span>
                        </button>
                      )}

                      {showTrabajos &&
                        (!lead.proyecto_id ? (
                          <button
                            type="button"
                            className={`${styles.actionBtn} ${styles.primaryAction}`}
                            onClick={() => handleToProject(lead)}
                            disabled={isBusy}
                          >
                            <Briefcase size={14} />
                            <span>Crear trabajo</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={styles.doneLink}
                            onClick={() => navigate('/trabajos')}
                          >
                            <Briefcase size={14} />
                            <span>Ver trabajo</span>
                          </button>
                        ))}
                    </div>

                    <div className={styles.secondaryActions}>
                      {lead.estado !== 'contactado' && (
                        <button
                          type="button"
                          className={styles.iconBtn}
                          onClick={() => handleSetEstado(lead, 'contactado')}
                          disabled={isBusy}
                          title="Marcar como contactado"
                        >
                          <Check size={15} />
                        </button>
                      )}
                      {isConfirmDel ? (
                        <div className={styles.confirmRow}>
                          <button
                            type="button"
                            className={styles.confirmYes}
                            onClick={() => handleDelete(lead)}
                          >
                            Eliminar
                          </button>
                          <button
                            type="button"
                            className={styles.iconBtn}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className={`${styles.iconBtn} ${styles.danger}`}
                          onClick={() => setConfirmDeleteId(lead.id)}
                          title="Eliminar"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
