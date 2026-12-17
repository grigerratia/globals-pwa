import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase } from '../../supabase';
import {
  BellRing,
  Trash2,
  UserPlus,
  UserCheck,
  Plus,
  Pencil,
  Check,
  X,
  RotateCcw,
  Search,
  Phone
} from 'lucide-react';
import styles from './AdminRRHHDashboard.module.scss';
import { logAudit } from '../../utils/audit';
import TopHeader from '../TopHeader/TopHeader';
import { requestFirebaseToken } from '../../firebase';
import { apiFetch } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { ASSIGNABLE_ROLES, ROLES, getRoleLabel, isMaster, canAccessTrabajos } from '../../config/roles';
import MasterSystemConfig from './MasterSystemConfig';

const CLOSED_STATES = new Set([
  'entregado y cerrado',
  'pagado y cerrado',
  'entregado',
  'cerrado'
]);

function norm(str) {
  return String(str || '').toLowerCase().trim();
}

function normalizeWhatsAppUrl(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits || digits.length < 7) return null;
  if (digits.startsWith('58') && digits.length >= 12) return `https://wa.me/${digits}`;
  if (digits.startsWith('0') && digits.length === 11) return `https://wa.me/58${digits.slice(1)}`;
  if (digits.length === 10 && digits.startsWith('4')) return `https://wa.me/58${digits}`;
  return `https://wa.me/${digits}`;
}

export default function AdminRRHHDashboard({ session }) {
  const { profile } = useAuth();
  const showMasterSystem = isMaster(profile?.rol);
  const showTrabajos = canAccessTrabajos(profile?.rol);

  const [proyectos, setProyectos] = useState([]);
  const [comprasGenerales, setComprasGenerales] = useState([]);
  const [comprasRecientes, setComprasRecientes] = useState([]);
  const [showRecientes, setShowRecientes] = useState(false);

  const [newCompraNombre, setNewCompraNombre] = useState('');
  const [newCompraProyectoId, setNewCompraProyectoId] = useState('');
  const [addingCompra, setAddingCompra] = useState(false);

  const [empleados, setEmpleados] = useState([]);
  const [empSearch, setEmpSearch] = useState('');
  const [pendingRoleSelection, setPendingRoleSelection] = useState({});
  const [editingUserId, setEditingUserId] = useState(null);
  const [editUserForm, setEditUserForm] = useState({ nombre: '', telefono: '' });
  const [savingUserEdit, setSavingUserEdit] = useState(false);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState(null);

  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('compras');
  const [finanzasFilter, setFinanzasFilter] = useState('por_aprobar');
  const [finanzasSearch, setFinanzasSearch] = useState('');

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newUserData, setNewUserData] = useState({
    nombre: '',
    email: '',
    password: '',
    rol: ROLES.DISENADOR,
    telefono: ''
  });
  const [creatingUser, setCreatingUser] = useState(false);
  const [modalError, setModalError] = useState('');

  const [feedback, setFeedback] = useState(null);
  const [undoItem, setUndoItem] = useState(null);
  const feedbackTimerRef = useRef(null);
  const undoTimerRef = useRef(null);

  const [pushPermission, setPushPermission] = useState(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return Notification.permission;
    }
    return 'default';
  });

  const showFeedback = useCallback((type, text) => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    setFeedback({ type, text });
    feedbackTimerRef.current = setTimeout(() => setFeedback(null), 4500);
  }, []);

  const setUndoAction = useCallback((payload) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoItem(payload);
    undoTimerRef.current = setTimeout(() => setUndoItem(null), 6500);
  }, []);

  const fetchUsers = useCallback(async () => {
    try {
      const data = await apiFetch('/api/admin/users');
      setEmpleados(data.users || []);
    } catch (err) {
      console.error('Error cargando personal:', err.message);
    }
  }, []);

  const fetchProyectos = useCallback(async () => {
    const { data: proyData, error } = await supabase
      .from('proyectos')
      .select('*')
      .neq('estado', 'Cancelado')
      .neq('estado', 'Cancelado_Oculto')
      .neq('estado', 'Archivado')
      .order('fecha_ultima_actualizacion', { ascending: false });

    if (!error && proyData) {
      setProyectos(proyData);
    }
  }, []);

  const fetchComprasGenerales = useCallback(async () => {
    const [pendRes, doneRes] = await Promise.all([
      supabase
        .from('compras_generales')
        .select('*')
        .eq('comprado', false)
        .order('created_at', { ascending: false }),
      supabase
        .from('compras_generales')
        .select('*')
        .eq('comprado', true)
        .order('updated_at', { ascending: false })
        .limit(8)
    ]);

    if (!pendRes.error && pendRes.data) setComprasGenerales(pendRes.data);
    if (!doneRes.error && doneRes.data) setComprasRecientes(doneRes.data);
  }, []);

  useEffect(() => {
    let isMounted = true;
    const init = async () => {
      await Promise.all([fetchProyectos(), fetchUsers(), fetchComprasGenerales()]);
      if (isMounted) setLoading(false);
    };
    init();

    const handleLocalChange = () => fetchProyectos();
    window.addEventListener('globals:proyectos-changed', handleLocalChange);

    const channel = supabase
      .channel(`admin_dashboard_${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'proyectos' }, fetchProyectos)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, fetchUsers)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'compras_generales' }, fetchComprasGenerales)
      .subscribe();

    return () => {
      isMounted = false;
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      window.removeEventListener('globals:proyectos-changed', handleLocalChange);
      supabase.removeChannel(channel);
    };
  }, [fetchProyectos, fetchUsers, fetchComprasGenerales]);

  const activeProjects = useMemo(
    () => proyectos.filter((p) => !CLOSED_STATES.has(norm(p.estado))),
    [proyectos]
  );

  const projectsWithPendingMats = useMemo(
    () =>
      activeProjects.filter(
        (p) => Array.isArray(p.materiales) && p.materiales.some((m) => !m.comprado)
      ),
    [activeProjects]
  );

  const materialsCount = useMemo(
    () =>
      comprasGenerales.length +
      (showTrabajos
        ? projectsWithPendingMats.reduce(
            (acc, p) => acc + (p.materiales?.filter((m) => !m.comprado).length || 0),
            0
          )
        : 0),
    [comprasGenerales, projectsWithPendingMats, showTrabajos]
  );

  const proyectosPorAprobar = useMemo(
    () => activeProjects.filter((p) => !p.presupuesto_aprobado),
    [activeProjects]
  );

  const proyectosAprobados = useMemo(
    () => activeProjects.filter((p) => Boolean(p.presupuesto_aprobado)),
    [activeProjects]
  );

  const proyectosPorCobrar = useMemo(
    () =>
      proyectos.filter(
        (p) => !p.pagado_completo && (Boolean(p.presupuesto_aprobado) || CLOSED_STATES.has(norm(p.estado)) || Boolean(p.instalado))
      ),
    [proyectos]
  );

  const finanzasList = useMemo(() => {
    const base =
      finanzasFilter === 'aprobados'
        ? proyectosAprobados
        : finanzasFilter === 'por_cobrar'
          ? proyectosPorCobrar
          : proyectosPorAprobar;
    const q = norm(finanzasSearch);
    if (!q) return base;
    return base.filter(
      (p) =>
        norm(p.titulo).includes(q) ||
        norm(p.cliente_empresa).includes(q) ||
        norm(p.cliente_nombre).includes(q) ||
        norm(p.estado).includes(q)
    );
  }, [finanzasFilter, finanzasSearch, proyectosAprobados, proyectosPorCobrar, proyectosPorAprobar]);

  const pendientes = useMemo(
    () => empleados.filter((e) => !e.activo || e.rol === ROLES.PENDIENTE),
    [empleados]
  );

  const activos = useMemo(() => {
    const list = empleados.filter((e) => e.activo && e.rol !== ROLES.PENDIENTE);
    const q = norm(empSearch);
    if (!q) return list;
    return list.filter(
      (e) =>
        norm(e.nombre).includes(q) ||
        norm(e.email).includes(q) ||
        norm(e.telefono).includes(q) ||
        norm(getRoleLabel(e.rol, e.cargo)).includes(q)
    );
  }, [empleados, empSearch]);

  const handleAddCompra = async (e) => {
    e.preventDefault();
    const nombre = newCompraNombre.trim();
    if (!nombre || addingCompra) return;

    setAddingCompra(true);
    try {
      if (newCompraProyectoId) {
        const target = proyectos.find((p) => String(p.id) === String(newCompraProyectoId));
        if (!target) throw new Error('Trabajo no encontrado.');
        const updatedMats = [...(target.materiales || []), { nombre, comprado: false }];
        const updates = {
          materiales: updatedMats,
          materiales_comprados: false,
          fecha_ultima_actualizacion: new Date().toISOString()
        };
        const { error } = await supabase.from('proyectos').update(updates).eq('id', target.id);
        if (error) throw error;
        setProyectos((prev) => prev.map((p) => (p.id === target.id ? { ...p, ...updates } : p)));
        logAudit(session, 'Agregó material a comprar (Admin)', {
          proyecto_id: target.id,
          titulo: target.titulo,
          material: nombre
        });
      } else {
        const { data, error } = await supabase
          .from('compras_generales')
          .insert([{ nombre, comprado: false, creado_por: session?.user?.id || null }])
          .select('*')
          .single();
        if (error) throw error;
        setComprasGenerales((prev) => [data, ...prev]);
        logAudit(session, 'Agregó compra general de Global\'s', { item: nombre });
      }
      setNewCompraNombre('');
    } catch (err) {
      showFeedback('err', err.message || 'No se pudo agregar la compra.');
    } finally {
      setAddingCompra(false);
    }
  };

  const handleToggleCompraGeneral = async (item, nextComprado = true) => {
    const prevPend = comprasGenerales;
    const prevDone = comprasRecientes;

    if (nextComprado) {
      setComprasGenerales((prev) => prev.filter((c) => c.id !== item.id));
      setComprasRecientes((prev) => [{ ...item, comprado: true }, ...prev].slice(0, 8));
    } else {
      setComprasRecientes((prev) => prev.filter((c) => c.id !== item.id));
      setComprasGenerales((prev) => [{ ...item, comprado: false }, ...prev]);
    }

    const { error } = await supabase
      .from('compras_generales')
      .update({ comprado: nextComprado, updated_at: new Date().toISOString() })
      .eq('id', item.id);

    if (error) {
      setComprasGenerales(prevPend);
      setComprasRecientes(prevDone);
      showFeedback('err', 'No se pudo actualizar la compra.');
      return;
    }

    if (nextComprado) {
      setUndoAction({
        label: `"${item.nombre}" marcado como comprado.`,
        undo: () => handleToggleCompraGeneral(item, false)
      });
    }
    logAudit(session, nextComprado ? 'Marcó compra general como comprada' : 'Restauró compra general', {
      item: item.nombre
    });
  };

  const handleDeleteCompraGeneral = async (item) => {
    const prev = comprasGenerales;
    setComprasGenerales((list) => list.filter((c) => c.id !== item.id));
    const { error } = await supabase.from('compras_generales').delete().eq('id', item.id);
    if (error) {
      setComprasGenerales(prev);
      showFeedback('err', 'No se pudo eliminar la compra.');
    }
  };

  const handleUpdateMaterial = async (proyecto, matIndex, newValue) => {
    const prevProyectos = proyectos;
    const updatedMats = [...(proyecto.materiales || [])];
    if (!updatedMats[matIndex]) return;
    const matName = updatedMats[matIndex].nombre;
    updatedMats[matIndex] = { ...updatedMats[matIndex], comprado: newValue };
    const isAllBought = updatedMats.length > 0 && updatedMats.every((m) => m.comprado);

    const updates = {
      materiales: updatedMats,
      materiales_comprados: isAllBought,
      fecha_ultima_actualizacion: new Date().toISOString()
    };

    setProyectos((prev) => prev.map((p) => (p.id === proyecto.id ? { ...p, ...updates } : p)));
    const { error } = await supabase.from('proyectos').update(updates).eq('id', proyecto.id);
    if (error) {
      setProyectos(prevProyectos);
      showFeedback('err', 'No se pudo actualizar el material.');
      return;
    }

    if (newValue) {
      setUndoAction({
        label: `"${matName}" marcado como comprado.`,
        undo: () => handleUpdateMaterial({ ...proyecto, ...updates }, matIndex, false)
      });
    }
    logAudit(session, 'Actualizó estado de material (Compras)', {
      proyecto_id: proyecto.id,
      material: matName,
      comprado: newValue
    });
  };

  const handleUpdateProjectFlag = async (proyecto, field, newValue) => {
    const prevProyectos = proyectos;
    const updates = {
      [field]: newValue,
      fecha_ultima_actualizacion: new Date().toISOString()
    };

    setProyectos((prev) => prev.map((p) => (p.id === proyecto.id ? { ...p, ...updates } : p)));
    const { error } = await supabase.from('proyectos').update(updates).eq('id', proyecto.id);
    if (error) {
      setProyectos(prevProyectos);
      showFeedback('err', 'No se pudo guardar el cambio.');
      return;
    }

    logAudit(
      session,
      field === 'presupuesto_aprobado'
        ? 'Actualizó aprobación de presupuesto (Admin)'
        : 'Actualizó pago completo (Admin)',
      { proyecto_id: proyecto.id, titulo: proyecto.titulo, [field]: newValue }
    );
  };

  const handleEnablePush = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showFeedback('err', 'Este navegador no soporta notificaciones Push.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setPushPermission(perm);
      if (perm === 'granted') {
        const token = await requestFirebaseToken();
        if (token && session?.user?.id) {
          await supabase.from('fcm_tokens').upsert({ token, user_id: session.user.id });
        }
        showFeedback('ok', 'Alertas Push activadas.');
      }
    } catch (err) {
      showFeedback('err', err.message || 'No se pudieron activar las alertas Push.');
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!newUserData.email || !newUserData.password || !newUserData.nombre) return;
    setCreatingUser(true);
    setModalError('');
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify(newUserData)
      });

      setIsCreateModalOpen(false);
      setNewUserData({ nombre: '', email: '', password: '', rol: ROLES.DISENADOR, telefono: '' });
      await fetchUsers();
      showFeedback('ok', 'Usuario registrado en el equipo.');
      logAudit(session, 'Creó usuario desde Admin/RRHH', { email: newUserData.email, rol: newUserData.rol });
    } catch (err) {
      setModalError(err.message || 'No se pudo registrar el usuario.');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleApproveUser = async (emp) => {
    const rolElegido = pendingRoleSelection[emp.id] || ROLES.DISENADOR;
    try {
      await apiFetch(`/api/admin/users/${emp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ rol: rolElegido, activo: true })
      });
      await fetchUsers();
      showFeedback('ok', `${emp.nombre || emp.email} aprobado.`);
      logAudit(session, 'Aprobó usuario pendiente', { email: emp.email, rol: rolElegido });
    } catch (err) {
      showFeedback('err', err.message || 'No se pudo aprobar el usuario.');
    }
  };

  const handleRoleChange = async (emp, nextRole) => {
    try {
      await apiFetch(`/api/admin/users/${emp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ rol: nextRole })
      });
      await fetchUsers();
      showFeedback('ok', `Rol actualizado para ${emp.nombre || emp.email}.`);
      logAudit(session, 'Cambió rol de usuario', { email: emp.email, rol: nextRole });
    } catch (err) {
      showFeedback('err', err.message || 'No se pudo cambiar el rol.');
    }
  };

  const startEditUser = (emp) => {
    setEditingUserId(emp.id);
    setConfirmDeleteUserId(null);
    setEditUserForm({
      nombre: emp.nombre || '',
      telefono: emp.telefono || ''
    });
  };

  const handleSaveUserEdit = async (emp) => {
    const nombreClean = editUserForm.nombre.trim();
    if (!nombreClean) {
      showFeedback('err', 'El nombre no puede quedar vacío.');
      return;
    }
    setSavingUserEdit(true);
    try {
      await apiFetch(`/api/admin/users/${emp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nombre: nombreClean,
          telefono: editUserForm.telefono.trim()
        })
      });
      setEditingUserId(null);
      await fetchUsers();
      showFeedback('ok', 'Datos del usuario actualizados.');
      logAudit(session, 'Editó datos de usuario (RRHH)', { email: emp.email });
    } catch (err) {
      showFeedback('err', err.message || 'No se pudo guardar los cambios.');
    } finally {
      setSavingUserEdit(false);
    }
  };

  const handleDeleteUser = async (emp) => {
    try {
      await apiFetch(`/api/admin/users/${emp.id}`, { method: 'DELETE' });
      setEmpleados((prev) => prev.filter((e) => e.id !== emp.id));
      setConfirmDeleteUserId(null);
      showFeedback('ok', `${emp.nombre || emp.email} eliminado del sistema.`);
      logAudit(session, 'Eliminó usuario del sistema', { email: emp.email });
    } catch (err) {
      showFeedback('err', err.message || 'No se pudo eliminar el usuario.');
    }
  };

  if (loading) {
    return (
      <div className={styles.page}>
        <TopHeader session={session} currentView="admin" />
        <div className={styles.loading}>
          <div className={styles.spinner} />
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <TopHeader session={session} currentView="admin" />

      <main className={styles.main}>
        <header className={styles.header}>
          <div className={styles.topRow}>
            <h1>EQUIPO Y ADMINISTRACIÓN</h1>
            {pushPermission !== 'granted' && (
              <button type="button" className={styles.pushBtn} onClick={handleEnablePush}>
                <BellRing size={15} />
                <span>Activar Push</span>
              </button>
            )}
          </div>

          <nav className={styles.tabs} aria-label="Secciones de administración">
            <button
              type="button"
              className={`${styles.tab} ${activeTab === 'compras' ? styles.activeTab : ''}`}
              onClick={() => setActiveTab('compras')}
            >
              <span>{showTrabajos ? 'Compras y Cobros' : 'Compras'}</span>
              {materialsCount > 0 && <span className={styles.tabCount}>{materialsCount}</span>}
            </button>

            <button
              type="button"
              className={`${styles.tab} ${activeTab === 'rrhh' ? styles.activeTab : ''}`}
              onClick={() => setActiveTab('rrhh')}
            >
              <span>Recursos Humanos</span>
              {pendientes.length > 0 && (
                <span className={styles.tabCountWarn}>{pendientes.length} por aprobar</span>
              )}
            </button>

            {showMasterSystem && (
              <button
                type="button"
                className={`${styles.tab} ${activeTab === 'sistema' ? styles.activeTab : ''}`}
                onClick={() => setActiveTab('sistema')}
              >
                <span>Sistema</span>
              </button>
            )}
          </nav>
        </header>

        {feedback && (
          <div className={`${styles.banner} ${styles[feedback.type]}`}>
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)} aria-label="Cerrar aviso">
              <X size={14} />
            </button>
          </div>
        )}

        {undoItem && (
          <div className={styles.undoBar}>
            <span>{undoItem.label}</span>
            <button
              type="button"
              onClick={() => {
                const fn = undoItem.undo;
                setUndoItem(null);
                fn();
              }}
            >
              <RotateCcw size={13} /> Deshacer
            </button>
          </div>
        )}

        {/* TAB 1: COMPRAS Y COBROS */}
        {activeTab === 'compras' && (
          <div className={styles.comprasGrid}>
            <section className={styles.surface}>
              <div className={styles.surfaceHead}>
                <h2>LISTA DE COMPRAS</h2>
                <span>{materialsCount} pendientes</span>
              </div>

              <form className={styles.quickCompraForm} onSubmit={handleAddCompra}>
                <input
                  type="text"
                  placeholder="Agregar material o compra..."
                  value={newCompraNombre}
                  onChange={(e) => setNewCompraNombre(e.target.value)}
                  disabled={addingCompra}
                />
                {showTrabajos && (
                  <select
                    value={newCompraProyectoId}
                    onChange={(e) => setNewCompraProyectoId(e.target.value)}
                    disabled={addingCompra}
                    aria-label="Destino de compra"
                  >
                    <option value="">Global&apos;s (general)</option>
                    {activeProjects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.titulo}
                      </option>
                    ))}
                  </select>
                )}
                <button type="submit" disabled={addingCompra || !newCompraNombre.trim()}>
                  <Plus size={15} />
                  <span>Agregar</span>
                </button>
              </form>

              {materialsCount === 0 ? (
                <p className={styles.empty}>Sin compras pendientes.</p>
              ) : (
                <div className={styles.groupList}>
                  {comprasGenerales.length > 0 && (
                    <div className={styles.itemGroup}>
                      <div className={styles.groupHead}>
                        <h3>COMPRAS PARA GLOBAL&apos;S</h3>
                        <span>General</span>
                      </div>
                      <ul className={styles.materialList}>
                        {comprasGenerales.map((item) => (
                          <li key={item.id} className={styles.compraRow}>
                            <label className={styles.checkRow}>
                              <input
                                type="checkbox"
                                checked={false}
                                onChange={() => handleToggleCompraGeneral(item, true)}
                              />
                              <span>{item.nombre}</span>
                            </label>
                            <button
                              type="button"
                              className={styles.iconAction}
                              onClick={() => handleDeleteCompraGeneral(item)}
                              title="Eliminar"
                              aria-label={`Eliminar ${item.nombre}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {showTrabajos &&
                    projectsWithPendingMats.map((p) => (
                    <div key={p.id} className={styles.itemGroup}>
                      <div className={styles.groupHead}>
                        <h3>{p.titulo}</h3>
                        {p.cliente_empresa && <span>{p.cliente_empresa}</span>}
                      </div>
                      <ul className={styles.materialList}>
                        {p.materiales.map((m, idx) => {
                          if (m.comprado) return null;
                          return (
                            <li key={`${p.id}-${idx}`} className={styles.compraRow}>
                              <label className={styles.checkRow}>
                                <input
                                  type="checkbox"
                                  checked={false}
                                  onChange={() => handleUpdateMaterial(p, idx, true)}
                                />
                                <span>
                                  {m.nombre}
                                  {m.cantidad ? ` (${m.cantidad})` : ''}
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}

              {comprasRecientes.length > 0 && (
                <div className={styles.recentWrap}>
                  <button
                    type="button"
                    className={styles.recentToggle}
                    onClick={() => setShowRecientes((v) => !v)}
                  >
                    {showRecientes
                      ? 'Ocultar comprados recientes'
                      : `Comprados recientes (${comprasRecientes.length})`}
                  </button>

                  {showRecientes && (
                    <ul className={styles.recentList}>
                      {comprasRecientes.map((item) => (
                        <li key={item.id}>
                          <span>{item.nombre}</span>
                          <button
                            type="button"
                            onClick={() => handleToggleCompraGeneral(item, false)}
                          >
                            Restaurar
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>

            {showTrabajos && (
              <section className={styles.surface}>
                <div className={styles.surfaceHead}>
                  <h2>PRESUPUESTOS Y COBROS</h2>
                </div>

              <div className={styles.subTabs}>
                <button
                  type="button"
                  className={finanzasFilter === 'por_aprobar' ? styles.subTabActive : styles.subTab}
                  onClick={() => setFinanzasFilter('por_aprobar')}
                >
                  Por aprobar ({proyectosPorAprobar.length})
                </button>
                <button
                  type="button"
                  className={finanzasFilter === 'aprobados' ? styles.subTabActive : styles.subTab}
                  onClick={() => setFinanzasFilter('aprobados')}
                >
                  Aprobados ({proyectosAprobados.length})
                </button>
                <button
                  type="button"
                  className={finanzasFilter === 'por_cobrar' ? styles.subTabActive : styles.subTab}
                  onClick={() => setFinanzasFilter('por_cobrar')}
                >
                  Por cobrar ({proyectosPorCobrar.length})
                </button>
              </div>

              {proyectos.length > 5 && (
                <div className={styles.finanzasSearchBox}>
                  <Search size={14} />
                  <input
                    type="text"
                    placeholder="Buscar trabajo o cliente..."
                    value={finanzasSearch}
                    onChange={(e) => setFinanzasSearch(e.target.value)}
                  />
                </div>
              )}

              {finanzasList.length === 0 ? (
                <p className={styles.empty}>Sin trabajos en esta vista.</p>
              ) : (
                <div className={styles.groupList}>
                  {finanzasList.map((p) => (
                    <div key={p.id} className={styles.finanzasItem}>
                      <div className={styles.finanzasTop}>
                        <h3>{p.titulo}</h3>
                        <span className={styles.metaLine}>
                          {[p.cliente_empresa, p.cliente_nombre].filter(Boolean).join(' · ')}
                        </span>
                      </div>

                      <div className={styles.flagsRow}>
                        <label className={styles.checkRow}>
                          <input
                            type="checkbox"
                            checked={Boolean(p.presupuesto_aprobado)}
                            onChange={(e) =>
                              handleUpdateProjectFlag(p, 'presupuesto_aprobado', e.target.checked)
                            }
                          />
                          <span>Presupuesto aprobado</span>
                        </label>

                        <label className={styles.checkRow}>
                          <input
                            type="checkbox"
                            checked={Boolean(p.pagado_completo)}
                            onChange={(e) =>
                              handleUpdateProjectFlag(p, 'pagado_completo', e.target.checked)
                            }
                          />
                          <span>Pago completo</span>
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
            )}
          </div>
        )}

        {/* TAB 2: RECURSOS HUMANOS */}
        {activeTab === 'rrhh' && (
          <div className={styles.rrhhStack}>
            {pendientes.length > 0 && (
              <section className={styles.pendingSurface}>
                <div className={styles.surfaceHead}>
                  <h2>SOLICITUDES PENDIENTES</h2>
                  <span>{pendientes.length} por aprobar</span>
                </div>

                <div className={styles.employeeGrid}>
                  {pendientes.map((emp) => (
                    <div key={emp.id} className={styles.pendingCard}>
                      <div className={styles.empTop}>
                        <div className={styles.empAvatar}>
                          {(emp.nombre || emp.email).charAt(0).toUpperCase()}
                        </div>
                        <div className={styles.empInfo}>
                          <h4>{emp.nombre || 'Sin nombre'}</h4>
                          <p className={styles.empMeta}>{emp.email}</p>
                          {emp.telefono && <p className={styles.empMeta}>{emp.telefono}</p>}
                        </div>
                      </div>

                      <div className={styles.pendingActions}>
                        <select
                          value={pendingRoleSelection[emp.id] || ROLES.DISENADOR}
                          onChange={(e) =>
                            setPendingRoleSelection((prev) => ({ ...prev, [emp.id]: e.target.value }))
                          }
                          aria-label="Asignar rol"
                        >
                          {ASSIGNABLE_ROLES.map((r) => (
                            <option key={r.value} value={r.value}>
                              {r.label}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          className={styles.approveBtn}
                          onClick={() => handleApproveUser(emp)}
                        >
                          <UserCheck size={14} /> Aprobar
                        </button>

                        {confirmDeleteUserId === emp.id ? (
                          <div className={styles.inlineConfirm}>
                            <button
                              type="button"
                              className={styles.confirmDanger}
                              onClick={() => handleDeleteUser(emp)}
                            >
                              Sí
                            </button>
                            <button
                              type="button"
                              className={styles.confirmCancel}
                              onClick={() => setConfirmDeleteUserId(null)}
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className={styles.iconAction}
                            onClick={() => setConfirmDeleteUserId(emp.id)}
                            title="Rechazar y eliminar"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className={styles.surface}>
              <div className={styles.rrhhHead}>
                <div className={styles.surfaceHead}>
                  <h2>PERSONAL ACTIVO</h2>
                  <span>{activos.length} personas</span>
                </div>

                <div className={styles.rrhhControls}>
                  <div className={styles.searchBox}>
                    <Search size={14} />
                    <input
                      type="text"
                      placeholder="Buscar persona o rol..."
                      value={empSearch}
                      onChange={(e) => setEmpSearch(e.target.value)}
                    />
                  </div>

                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => {
                      setModalError('');
                      setIsCreateModalOpen(true);
                    }}
                  >
                    <UserPlus size={15} />
                    <span>Registrar usuario</span>
                  </button>
                </div>
              </div>

              {activos.length === 0 ? (
                <p className={styles.empty}>No se encontró personal con ese criterio.</p>
              ) : (
                <div className={styles.employeeGrid}>
                  {activos.map((emp) => {
                    const isEditing = editingUserId === emp.id;
                    const isSelf = emp.id === session?.user?.id;
                    const isEmpMaster = emp.rol === ROLES.MASTER;
                    const canEditEmp = !isEmpMaster || showMasterSystem;
                    const canDeleteEmp = !isSelf && !isEmpMaster;
                    const waUrl = normalizeWhatsAppUrl(emp.telefono);

                    return (
                      <div key={emp.id} className={styles.employeeCard}>
                        <div className={styles.empTop}>
                          <div className={styles.empAvatar}>
                            {(emp.nombre || emp.email).charAt(0).toUpperCase()}
                          </div>

                          <div className={styles.empInfo}>
                            {isEditing ? (
                              <div className={styles.editFields}>
                                <input
                                  type="text"
                                  value={editUserForm.nombre}
                                  onChange={(e) =>
                                    setEditUserForm((prev) => ({ ...prev, nombre: e.target.value }))
                                  }
                                  placeholder="Nombre y apellido"
                                  disabled={savingUserEdit}
                                />
                                <input
                                  type="tel"
                                  value={editUserForm.telefono}
                                  onChange={(e) =>
                                    setEditUserForm((prev) => ({ ...prev, telefono: e.target.value }))
                                  }
                                  placeholder="WhatsApp (ej. 04141234567)"
                                  disabled={savingUserEdit}
                                />
                              </div>
                            ) : (
                              <>
                                <h4>{emp.nombre || 'Sin nombre'}</h4>
                                <p className={styles.empMeta}>{emp.email}</p>
                                {emp.telefono ? (
                                  waUrl ? (
                                    <a
                                      href={waUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className={styles.phoneLink}
                                    >
                                      <Phone size={12} /> {emp.telefono}
                                    </a>
                                  ) : (
                                    <p className={styles.empMeta}>{emp.telefono}</p>
                                  )
                                ) : (
                                  <p className={styles.missingTel}>Sin WhatsApp registrado</p>
                                )}
                              </>
                            )}
                          </div>

                          <div className={styles.empRowActions}>
                            {isEditing ? (
                              <>
                                <button
                                  type="button"
                                  className={styles.iconActionOk}
                                  onClick={() => handleSaveUserEdit(emp)}
                                  disabled={savingUserEdit}
                                  title="Guardar"
                                >
                                  <Check size={15} />
                                </button>
                                <button
                                  type="button"
                                  className={styles.iconAction}
                                  onClick={() => setEditingUserId(null)}
                                  disabled={savingUserEdit}
                                  title="Cancelar"
                                >
                                  <X size={15} />
                                </button>
                              </>
                            ) : (
                              <>
                                {canEditEmp && (
                                  <button
                                    type="button"
                                    className={styles.iconAction}
                                    onClick={() => startEditUser(emp)}
                                    title="Editar nombre y WhatsApp"
                                  >
                                    <Pencil size={14} />
                                  </button>
                                )}
                                {canDeleteEmp &&
                                  (confirmDeleteUserId === emp.id ? (
                                    <div className={styles.inlineConfirm}>
                                      <button
                                        type="button"
                                        className={styles.confirmDanger}
                                        onClick={() => handleDeleteUser(emp)}
                                      >
                                        Sí
                                      </button>
                                      <button
                                        type="button"
                                        className={styles.confirmCancel}
                                        onClick={() => setConfirmDeleteUserId(null)}
                                      >
                                        No
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      className={styles.iconAction}
                                      onClick={() => {
                                        setEditingUserId(null);
                                        setConfirmDeleteUserId(emp.id);
                                      }}
                                      title={`Eliminar ${emp.nombre || emp.email}`}
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  ))}
                              </>
                            )}
                          </div>
                        </div>

                        <div className={styles.empRoleBar}>
                          {isEmpMaster ? (
                            <span className={styles.empRoleStatic}>{getRoleLabel(emp.rol, emp.cargo)}</span>
                          ) : (
                            <select
                              value={emp.rol}
                              onChange={(e) => handleRoleChange(emp, e.target.value)}
                              className={styles.roleSelect}
                              aria-label={`Rol de ${emp.nombre || emp.email}`}
                            >
                              {!ASSIGNABLE_ROLES.some((r) => r.value === emp.rol) && (
                                <option value={emp.rol}>
                                  {getRoleLabel(emp.rol, emp.cargo)}
                                </option>
                              )}
                              {ASSIGNABLE_ROLES.map((r) => (
                                <option key={r.value} value={r.value}>
                                  {r.label}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: SISTEMA (MASTER) */}
        {activeTab === 'sistema' && showMasterSystem && <MasterSystemConfig />}
      </main>

      {isCreateModalOpen && (
        <div className={styles.modalOverlay} onClick={() => setIsCreateModalOpen(false)}>
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHead}>
              <h3>REGISTRAR USUARIO</h3>
              <button type="button" onClick={() => setIsCreateModalOpen(false)} aria-label="Cerrar">
                <X size={18} />
              </button>
            </div>

            {modalError && <div className={`${styles.banner} ${styles.err}`}>{modalError}</div>}

            <form onSubmit={handleCreateUser} className={styles.modalForm}>
              <div className={styles.formGroup}>
                <label>Nombre y apellido</label>
                <input
                  type="text"
                  value={newUserData.nombre}
                  onChange={(e) => setNewUserData({ ...newUserData, nombre: e.target.value })}
                  placeholder="Ej: María Hernández"
                  required
                />
              </div>

              <div className={styles.formGroup}>
                <label>Correo electrónico</label>
                <input
                  type="email"
                  value={newUserData.email}
                  onChange={(e) => setNewUserData({ ...newUserData, email: e.target.value })}
                  placeholder="usuario@globals.com"
                  required
                />
              </div>

              <div className={styles.formGroup}>
                <label>Contraseña</label>
                <input
                  type="password"
                  value={newUserData.password}
                  onChange={(e) => setNewUserData({ ...newUserData, password: e.target.value })}
                  placeholder="Mínimo 6 caracteres"
                  minLength={6}
                  required
                />
              </div>

              <div className={styles.formGroup}>
                <label>Rol</label>
                <select
                  value={newUserData.rol}
                  onChange={(e) => setNewUserData({ ...newUserData, rol: e.target.value })}
                >
                  {ASSIGNABLE_ROLES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.formGroup}>
                <label>Teléfono (WhatsApp)</label>
                <input
                  type="tel"
                  value={newUserData.telefono}
                  onChange={(e) => setNewUserData({ ...newUserData, telefono: e.target.value })}
                  placeholder="Ej: 04141234567"
                />
              </div>

              <div className={styles.modalActions}>
                <button
                  type="button"
                  className={styles.ghostBtn}
                  onClick={() => setIsCreateModalOpen(false)}
                >
                  Cancelar
                </button>
                <button type="submit" className={styles.primaryBtn} disabled={creatingUser}>
                  {creatingUser ? 'Registrando...' : 'Crear usuario'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
