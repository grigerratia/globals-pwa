import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../supabase';
import { ShoppingCart, DollarSign, Users, Bell, BellRing, Trash2, UserPlus, UserCheck, Sliders, Plus } from 'lucide-react';
import styles from './AdminRRHHDashboard.module.scss';
import { logAudit } from '../../utils/audit';
import TopHeader from '../TopHeader/TopHeader';
import { requestFirebaseToken } from '../../firebase';
import { apiFetch } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { ASSIGNABLE_ROLES, ROLES, getRoleLabel, isMaster } from '../../config/roles';
import MasterSystemConfig from './MasterSystemConfig';

export default function AdminRRHHDashboard({ session }) {
  const { profile } = useAuth();
  const showMasterSystem = isMaster(profile?.rol);
  const [proyectos, setProyectos] = useState([]);
  const [comprasGenerales, setComprasGenerales] = useState([]);
  const [newCompraNombre, setNewCompraNombre] = useState('');
  const [newCompraProyectoId, setNewCompraProyectoId] = useState('');
  const [addingCompra, setAddingCompra] = useState(false);
  const [compraError, setCompraError] = useState('');
  const [empleados, setEmpleados] = useState([]);
  const [pendingRoleSelection, setPendingRoleSelection] = useState({});
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('compras');
  const [presupuestoTab, setPresupuestoTab] = useState('aprobados');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newUserData, setNewUserData] = useState({
    nombre: '',
    email: '',
    password: '',
    rol: ROLES.DISENADOR,
    telefono: ''
  });
  const [creatingUser, setCreatingUser] = useState(false);
  const [pushPermission, setPushPermission] = useState(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return Notification.permission;
    }
    return 'default';
  });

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
      .neq('estado', 'Archivado');

    if (!error && proyData) {
      setProyectos(proyData);
    }
  }, []);

  const fetchComprasGenerales = useCallback(async () => {
    const { data, error } = await supabase
      .from('compras_generales')
      .select('*')
      .eq('comprado', false)
      .order('created_at', { ascending: false });

    if (!error && data) {
      setComprasGenerales(data);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    Promise.all([fetchProyectos(), fetchUsers(), fetchComprasGenerales()]).finally(() => {
      if (isMounted) setLoading(false);
    });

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
      window.removeEventListener('globals:proyectos-changed', handleLocalChange);
      supabase.removeChannel(channel);
    };
  }, [fetchProyectos, fetchUsers, fetchComprasGenerales]);

  const handleAddCompra = async (e) => {
    e.preventDefault();
    const nombre = newCompraNombre.trim();
    if (!nombre || addingCompra) return;

    setAddingCompra(true);
    setCompraError('');
    try {
      if (newCompraProyectoId) {
        const target = proyectos.find((p) => String(p.id) === String(newCompraProyectoId));
        if (!target) throw new Error('Proyecto no encontrado.');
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
          .insert([
            {
              nombre,
              comprado: false,
              creado_por: session?.user?.id || null
            }
          ])
          .select('*')
          .single();
        if (error) {
          if (error.message?.includes('compras_generales')) {
            throw new Error('Falta ejecutar supabase_compras_generales.sql en Supabase.');
          }
          throw error;
        }
        setComprasGenerales((prev) => [data, ...prev]);
        logAudit(session, 'Agregó compra general de Global\'s', { item: nombre });
      }
      setNewCompraNombre('');
    } catch (err) {
      setCompraError(err.message || 'No se pudo agregar la compra.');
    } finally {
      setAddingCompra(false);
    }
  };

  const handleToggleCompraGeneral = async (item) => {
    setComprasGenerales((prev) => prev.filter((c) => c.id !== item.id));
    const { error } = await supabase
      .from('compras_generales')
      .update({ comprado: true, updated_at: new Date().toISOString() })
      .eq('id', item.id);
    if (error) {
      fetchComprasGenerales();
      return;
    }
    logAudit(session, 'Marcó compra general como comprada', { item: item.nombre });
  };

  const handleDeleteCompraGeneral = async (item) => {
    setComprasGenerales((prev) => prev.filter((c) => c.id !== item.id));
    await supabase.from('compras_generales').delete().eq('id', item.id);
  };

  const handleUpdateMaterial = async (proyecto, matIndex, newValue) => {
    const updatedMats = [...(proyecto.materiales || [])];
    updatedMats[matIndex] = { ...updatedMats[matIndex], comprado: newValue };
    const isAllBought = updatedMats.length > 0 && updatedMats.every((m) => m.comprado);

    const updates = {
      materiales: updatedMats,
      materiales_comprados: isAllBought,
      fecha_ultima_actualizacion: new Date().toISOString()
    };

    setProyectos((prev) => prev.map((p) => (p.id === proyecto.id ? { ...p, ...updates } : p)));
    await supabase.from('proyectos').update(updates).eq('id', proyecto.id);
    logAudit(session, 'Actualizó estado de material (Compras)', {
      proyecto_id: proyecto.id,
      material: updatedMats[matIndex].nombre
    });
  };

  const handleUpdatePresupuesto = async (proyectoId, newValue) => {
    const updates = {
      presupuesto_aprobado: newValue,
      fecha_ultima_actualizacion: new Date().toISOString()
    };

    setProyectos((prev) => prev.map((p) => (p.id === proyectoId ? { ...p, ...updates } : p)));
    await supabase.from('proyectos').update(updates).eq('id', proyectoId);
    const p = proyectos.find((item) => item.id === proyectoId);
    logAudit(session, 'Actualizó aprobación de presupuesto (Admin)', {
      proyecto_id: proyectoId,
      titulo: p?.titulo
    });
  };

  const handleEnablePush = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      alert('Las notificaciones Push no están soportadas en este navegador.');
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
        alert('Notificaciones Push activadas.');
      }
    } catch (e) {
      console.error('Error al activar push:', e);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!newUserData.email || !newUserData.password || !newUserData.nombre) return;
    setCreatingUser(true);
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify(newUserData)
      });

      setIsCreateModalOpen(false);
      setNewUserData({ nombre: '', email: '', password: '', rol: ROLES.DISENADOR, telefono: '' });
      await fetchUsers();
      logAudit(session, 'Creó usuario desde Admin/RRHH', { email: newUserData.email, rol: newUserData.rol });
    } catch (err) {
      alert(`Error al crear usuario: ${err.message}`);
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
      logAudit(session, 'Aprobó usuario pendiente', { email: emp.email, rol: rolElegido });
    } catch (err) {
      alert(`No se pudo aprobar: ${err.message}`);
    }
  };

  const handleRoleChange = async (emp, nextRole) => {
    try {
      await apiFetch(`/api/admin/users/${emp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ rol: nextRole })
      });
      await fetchUsers();
      logAudit(session, 'Cambió rol de usuario', { email: emp.email, rol: nextRole });
    } catch (err) {
      alert(`No se pudo cambiar el rol: ${err.message}`);
    }
  };

  const handleDeleteUser = async (emp) => {
    const nom = emp.nombre || emp.email;
    if (!window.confirm(`¿Eliminar permanentemente a "${nom}" del sistema? Esta acción no se puede deshacer.`)) {
      return;
    }
    try {
      await apiFetch(`/api/admin/users/${emp.id}`, { method: 'DELETE' });
      setEmpleados((prev) => prev.filter((e) => e.id !== emp.id));
      logAudit(session, 'Eliminó usuario del sistema', { email: emp.email });
    } catch (err) {
      alert(`No se pudo eliminar: ${err.message}`);
    }
  };

  const proyectosConCompras = proyectos.filter((p) => p.materiales && p.materiales.length > 0);
  const proyectosPresupuestoAprobado = proyectos.filter((p) => !!p.presupuesto_aprobado);
  const proyectosPendientesPresupuesto = proyectos.filter((p) => !p.presupuesto_aprobado);
  const materialsCount =
    comprasGenerales.length +
    proyectosConCompras.reduce(
      (acc, p) => acc + (p.materiales?.filter((m) => !m.comprado).length || 0),
      0
    );

  const pendientes = empleados.filter((e) => !e.activo || e.rol === ROLES.PENDIENTE);
  const activos = empleados.filter((e) => e.activo && e.rol !== ROLES.PENDIENTE);

  if (loading) {
    return <div className={styles.loading}>Cargando panel de administración...</div>;
  }

  return (
    <>
      <TopHeader session={session} currentView="admin" />
      <div className={styles.dashboardContainer}>
        <header className={styles.header}>
          <div>
            <h1>Panel de Administración y RRHH</h1>
            <p>Gestiona compras, presupuestos y personal corporativo.</p>
          </div>
          <div className={styles.headerActions}>
            {pushPermission === 'granted' ? (
              <div className={styles.pushActiveBadge}>
                <Bell size={16} /> Notificaciones Push Activas
              </div>
            ) : (
              <button className={styles.pushActivateBtn} onClick={handleEnablePush}>
                <BellRing size={16} /> Activar Notificaciones Push
              </button>
            )}
          </div>
        </header>

        <div className={styles.tabs}>
          <button
            className={activeTab === 'compras' ? styles.activeTab : ''}
            onClick={() => setActiveTab('compras')}
          >
            <ShoppingCart size={18} /> Compras y Presupuestos
          </button>
          <button
            className={activeTab === 'rrhh' ? styles.activeTab : ''}
            onClick={() => setActiveTab('rrhh')}
          >
            <Users size={18} /> Recursos Humanos
            {pendientes.length > 0 && (
              <span className={styles.badgeWarning} style={{ marginLeft: '6px' }}>
                {pendientes.length} por aprobar
              </span>
            )}
          </button>
          {showMasterSystem && (
            <button
              className={activeTab === 'sistema' ? styles.activeTab : ''}
              onClick={() => setActiveTab('sistema')}
            >
              <Sliders size={18} /> Sistema (Master)
            </button>
          )}
        </div>

        <div className={styles.content}>
          {activeTab === 'compras' && (
            <div className={styles.comprasGrid}>
              <div className={styles.panel}>
                <div className={styles.panelHeader}>
                  <h2><ShoppingCart size={20} /> Lista de Compras Pendientes ({materialsCount})</h2>
                </div>
                <div className={styles.panelBody}>
                  <form className={styles.quickCompraForm} onSubmit={handleAddCompra}>
                    <input
                      type="text"
                      placeholder="Agregar compra o material..."
                      value={newCompraNombre}
                      onChange={(e) => setNewCompraNombre(e.target.value)}
                      disabled={addingCompra}
                    />
                    <select
                      value={newCompraProyectoId}
                      onChange={(e) => setNewCompraProyectoId(e.target.value)}
                      disabled={addingCompra}
                      aria-label="Destino de compra"
                    >
                      <option value="">Global's (compra general)</option>
                      {proyectos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.titulo}
                        </option>
                      ))}
                    </select>
                    <button type="submit" disabled={addingCompra || !newCompraNombre.trim()}>
                      <Plus size={15} />
                      <span>Agregar</span>
                    </button>
                  </form>
                  {compraError && <p className={styles.compraError}>{compraError}</p>}

                  {comprasGenerales.length > 0 && (
                    <div className={styles.projectCard}>
                      <div className={styles.projectHeader}>
                        <h3>Compras para Global's</h3>
                        <span className={styles.badge}>General</span>
                      </div>
                      <ul className={styles.materialList}>
                        {comprasGenerales.map((item) => (
                          <li key={item.id} className={styles.generalCompraRow}>
                            <label className={styles.checkContainer}>
                              <input
                                type="checkbox"
                                checked={false}
                                onChange={() => handleToggleCompraGeneral(item)}
                              />
                              <span className={styles.checkmark}></span>
                              {item.nombre}
                            </label>
                            <button
                              type="button"
                              className={styles.removeCompraBtn}
                              onClick={() => handleDeleteCompraGeneral(item)}
                              title="Eliminar"
                            >
                              <Trash2 size={14} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {proyectosConCompras.length === 0 && comprasGenerales.length === 0 ? (
                    <p className={styles.empty}>No hay compras pendientes registradas.</p>
                  ) : (
                    proyectosConCompras.map((p) => {
                      const matsPend = p.materiales?.filter((m) => !m.comprado) || [];
                      if (matsPend.length === 0) return null;
                      return (
                        <div key={p.id} className={styles.projectCard}>
                          <div className={styles.projectHeader}>
                            <h3>{p.titulo}</h3>
                            <span className={styles.badge}>{p.estado}</span>
                          </div>
                          <ul className={styles.materialList}>
                            {p.materiales.map((m, idx) => {
                              if (m.comprado) return null;
                              return (
                                <li key={idx}>
                                  <label className={styles.checkContainer}>
                                    <input
                                      type="checkbox"
                                      checked={m.comprado}
                                      onChange={(e) => handleUpdateMaterial(p, idx, e.target.checked)}
                                    />
                                    <span className={styles.checkmark}></span>
                                    {m.nombre}
                                  </label>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className={styles.panel}>
                <div className={styles.panelHeader}>
                  <h2>
                    <DollarSign size={20} />
                    {presupuestoTab === 'aprobados'
                      ? `Presupuestos Aprobados (${proyectosPresupuestoAprobado.length})`
                      : `Presupuestos por Aprobar (${proyectosPendientesPresupuesto.length})`}
                  </h2>
                  <div className={styles.filterPills}>
                    <button
                      className={presupuestoTab === 'aprobados' ? styles.filterPillActive : styles.filterPill}
                      onClick={() => setPresupuestoTab('aprobados')}
                    >
                      Aprobados ({proyectosPresupuestoAprobado.length})
                    </button>
                    <button
                      className={presupuestoTab === 'pendientes' ? styles.filterPillActive : styles.filterPill}
                      onClick={() => setPresupuestoTab('pendientes')}
                    >
                      Por Aprobar ({proyectosPendientesPresupuesto.length})
                    </button>
                  </div>
                </div>
                <div className={styles.panelBody}>
                  {(presupuestoTab === 'aprobados'
                    ? proyectosPresupuestoAprobado
                    : proyectosPendientesPresupuesto
                  ).map((p) => (
                    <div key={p.id} className={styles.projectCard}>
                      <div className={styles.projectHeader}>
                        <h3>{p.titulo}</h3>
                        <span className={p.presupuesto_aprobado ? styles.badgeSuccess : styles.badgeWarning}>
                          {p.presupuesto_aprobado ? 'Aprobado' : 'Pendiente'}
                        </span>
                      </div>
                      <div className={styles.projectDetails}>
                        <p><strong>Contacto:</strong> {p.cliente_nombre || p.cliente_empresa || 'N/A'}</p>
                        <p><strong>Fase:</strong> {p.estado}</p>
                      </div>
                      <div className={styles.actions}>
                        <label className={styles.checkContainer}>
                          <input
                            type="checkbox"
                            checked={!!p.presupuesto_aprobado}
                            onChange={(e) => handleUpdatePresupuesto(p.id, e.target.checked)}
                          />
                          <span className={styles.checkmark}></span>
                          {p.presupuesto_aprobado ? 'Presupuesto Aprobado' : 'Marcar como Presupuesto Aprobado'}
                        </label>
                      </div>
                    </div>
                  ))}
                  {((presupuestoTab === 'aprobados' && proyectosPresupuestoAprobado.length === 0) ||
                    (presupuestoTab === 'pendientes' && proyectosPendientesPresupuesto.length === 0)) && (
                    <p className={styles.empty}>No hay proyectos en esta lista.</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'rrhh' && (
            <div className={styles.rrhhPanel}>
              {pendientes.length > 0 && (
                <div style={{ marginBottom: '2rem', padding: '1.25rem', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '12px' }}>
                  <h3 style={{ margin: '0 0 1rem 0', color: '#92400e', fontSize: '1rem' }}>
                    Solicitudes Pendientes de Aprobación ({pendientes.length})
                  </h3>
                  <div className={styles.employeeGrid}>
                    {pendientes.map((emp) => (
                      <div key={emp.id} className={styles.employeeCard} style={{ flexDirection: 'column', alignItems: 'stretch', background: '#ffffff' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          <div className={styles.empAvatar}>
                            {(emp.nombre || emp.email).charAt(0).toUpperCase()}
                          </div>
                          <div className={styles.empInfo}>
                            <h4>{emp.nombre || 'Sin nombre'}</h4>
                            <p className={styles.empEmail}>{emp.email}</p>
                            {emp.telefono && <p className={styles.empTel}>📞 {emp.telefono}</p>}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
                          <select
                            value={pendingRoleSelection[emp.id] || ROLES.DISENADOR}
                            onChange={(e) => setPendingRoleSelection((prev) => ({ ...prev, [emp.id]: e.target.value }))}
                            style={{ flex: 1, padding: '0.45rem', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                          >
                            {ASSIGNABLE_ROLES.map((r) => (
                              <option key={r.value} value={r.value}>{r.label}</option>
                            ))}
                          </select>
                          <button
                            onClick={() => handleApproveUser(emp)}
                            style={{ background: '#16a34a', color: '#fff', border: 'none', borderRadius: '6px', padding: '0.45rem 0.75rem', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                          >
                            <UserCheck size={15} /> Aprobar
                          </button>
                          <button
                            className={styles.deleteUserBtn}
                            onClick={() => handleDeleteUser(emp)}
                            title="Rechazar y eliminar"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className={styles.panelHeader} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2><Users size={20} /> Directorio de Personal Activo ({activos.length})</h2>
                <button className={styles.createUserBtn} onClick={() => setIsCreateModalOpen(true)}>
                  <UserPlus size={16} /> Registrar Usuario
                </button>
              </div>
              <div className={styles.panelBody}>
                <div className={styles.employeeGrid}>
                  {activos.map((emp) => (
                    <div key={emp.id} className={styles.employeeCard}>
                      <div className={styles.empAvatar}>
                        {(emp.nombre || emp.email).charAt(0).toUpperCase()}
                      </div>
                      <div className={styles.empInfo} style={{ flex: 1, minWidth: 0 }}>
                        <h4>{emp.nombre || 'Sin nombre'}</h4>
                        {emp.rol === ROLES.MASTER ? (
                          <p className={styles.empRole}>{getRoleLabel(emp.rol, emp.cargo)}</p>
                        ) : (
                          <select
                            value={emp.rol}
                            onChange={(e) => handleRoleChange(emp, e.target.value)}
                            style={{
                              margin: '0.25rem 0',
                              fontSize: '0.8rem',
                              padding: '0.2rem 0.4rem',
                              borderRadius: '6px',
                              border: '1px solid #cbd5e1',
                              color: '#1d4ed8',
                              fontWeight: 600,
                              maxWidth: '100%'
                            }}
                          >
                            {ASSIGNABLE_ROLES.map((r) => (
                              <option key={r.value} value={r.value}>{r.label}</option>
                            ))}
                          </select>
                        )}
                        <p className={styles.empEmail}>{emp.email}</p>
                        {emp.telefono && <p className={styles.empTel}>📞 {emp.telefono}</p>}
                      </div>
                      {emp.id !== session?.user?.id && emp.rol !== ROLES.MASTER && (
                        <button
                          className={styles.deleteUserBtn}
                          onClick={() => handleDeleteUser(emp)}
                          title={`Eliminar ${emp.nombre || emp.email}`}
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  ))}
                  {activos.length === 0 && <p>No se encontraron empleados activos.</p>}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'sistema' && showMasterSystem && <MasterSystemConfig />}
        </div>

        {isCreateModalOpen && (
          <div className={styles.modalOverlay} onClick={() => setIsCreateModalOpen(false)}>
            <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
              <h3>Registrar Nuevo Usuario</h3>
              <form onSubmit={handleCreateUser}>
                <div className={styles.formGroup}>
                  <label>Nombre y Apellido</label>
                  <input
                    type="text"
                    value={newUserData.nombre}
                    onChange={(e) => setNewUserData({ ...newUserData, nombre: e.target.value })}
                    placeholder="Ej: María Hernández"
                    required
                  />
                </div>
                <div className={styles.formGroup}>
                  <label>Correo Electrónico</label>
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
                  <label>Rol en la Empresa</label>
                  <select
                    value={newUserData.rol}
                    onChange={(e) => setNewUserData({ ...newUserData, rol: e.target.value })}
                  >
                    {ASSIGNABLE_ROLES.map((r) => (
                      <option key={r.value} value={r.value}>{r.label}</option>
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
                  <button type="button" className={styles.cancelBtn} onClick={() => setIsCreateModalOpen(false)}>
                    Cancelar
                  </button>
                  <button type="submit" className={styles.submitBtn} disabled={creatingUser}>
                    {creatingUser ? 'Registrando...' : 'Crear Usuario'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
