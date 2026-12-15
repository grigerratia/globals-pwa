import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../supabase';
import { apiFetch } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { isBoardManager, isSuperAdmin } from '../../config/roles';
import { isUserAssignedToProject } from '../../utils/visibility';
import { Archive, Trash2, MoreVertical, Plus, X, Search, Clock, User, List } from 'lucide-react';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  closestCorners
} from '@dnd-kit/core';
import { arrayMove, SortableContext, horizontalListSortingStrategy } from '@dnd-kit/sortable';
import { extractSearchableText, matchesFuzzy } from '../../utils/fuzzySearch';
import styles from './KanbanBoard.module.scss';
import KanbanColumn from '../KanbanColumn/KanbanColumn';
import KanbanCard from '../KanbanCard/KanbanCard';
import AddColumnModal from '../Modals/AddColumnModal';
import AddProjectModal from '../Modals/AddProjectModal';
import ProjectDetailModal from '../Modals/ProjectDetailModal';
import CanceladosModal from '../Modals/CanceladosModal';
import TopHeader from '../TopHeader/TopHeader';
import { logAudit } from '../../utils/audit';
import { UNASSIGNED_COLUMN, ensureUnassignedColumn } from '../../utils/boardColumns';

const defaultEstados = [
  'Levantamiento Técnico',
  'Diseño y Aprobación',
  'Logística y Materiales',
  'En Fabricación',
  'Instalación y Montaje',
  'Entregado y Cerrado'
];

function isClosedProjectState(estado) {
  const e = String(estado || '').toLowerCase().trim();
  return e.includes('entregado') || e.includes('pagado y cerrado') || e === 'cerrado';
}

function isCanceledProjectState(estado) {
  return String(estado || '').toLowerCase().includes('cancelado');
}

const getTextForBg = (bg) => {
  const map = {
    '#f8fafc': '#334155',
    '#fee2e2': '#991b1b',
    '#ffedd5': '#9a3412',
    '#fef3c7': '#92400e',
    '#dcfce7': '#166534',
    '#e0f2fe': '#075985',
    '#ede9fe': '#5b21b6',
    '#fce7f3': '#9d174d',
    'linear-gradient(135deg, #f6d365 0%, #fda085 100%)': '#78350f',
    'linear-gradient(135deg, #84fab0 0%, #8fd3f4 100%)': '#064e3b',
    'linear-gradient(135deg, #a18cd1 0%, #fbc2eb 100%)': '#4c1d95',
    'linear-gradient(135deg, #ff9a9e 0%, #fecfef 99%, #fecfef 100%)': '#831843',
    'linear-gradient(135deg, #fbc2eb 0%, #a6c1ee 100%)': '#312e81',
    'linear-gradient(135deg, #e0c3fc 0%, #8ec5fc 100%)': '#312e81',
    'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)': '#082f49',
    'linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)': '#064e3b',
    '#f1f5f9': '#334155'
  };
  return map[bg] || '#334155';
};

export default function KanbanBoard({ session: sessionProp }) {
  const navigate = useNavigate();
  const { session: ctxSession, profile } = useAuth();
  const session = sessionProp || ctxSession;
  const rol = profile?.rol;
  const userId = session?.user?.id;
  const userEmail = session?.user?.email || profile?.email || '';
  const canManageBoard = isBoardManager(rol);
  const canEditColumns = isSuperAdmin(rol);

  const [estados, setEstados] = useState([]);
  const [columnas, setColumnas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Filtro en vivo y navegación rápida
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState('todos'); // 'todos' | 'mios' | 'atrasados'

  const [proyectoActivo, setProyectoActivo] = useState(null);
  const [columnaActiva, setColumnaActiva] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [estadoOrigenReal, setEstadoOrigenReal] = useState(null);

  const mouseSensor = useSensor(MouseSensor, { activationConstraint: { distance: 5 } });
  const touchSensor = useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } });
  const sensors = useSensors(mouseSensor, touchSensor);

  const [isAddColumnOpen, setIsAddColumnOpen] = useState(false);
  const [addProjectColumnId, setAddProjectColumnId] = useState(null);
  const [proyectoDetalleId, setProyectoDetalleId] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  const [showCancelados, setShowCancelados] = useState(false);
  const [boardError, setBoardError] = useState(null);
  const [columnColors, setColumnColors] = useState(() => {
    try { return JSON.parse(localStorage.getItem('globals_column_colors') || '{}'); } catch { return {}; }
  });

  const boardRef = useRef(null);
  const dragInfo = useRef({ isDragging: false, startX: 0, scrollLeft: 0 });
  const columnasRef = useRef(columnas);
  const mutatingRef = useRef(false);
  useEffect(() => { columnasRef.current = columnas; }, [columnas]);

  const handleMouseDown = (e) => {
    if (e.target !== boardRef.current) return;
    dragInfo.current.isDragging = true;
    dragInfo.current.startX = e.pageX - boardRef.current.offsetLeft;
    dragInfo.current.scrollLeft = boardRef.current.scrollLeft;
    boardRef.current.classList.add(styles.isDraggingBoard);
  };
  const handleMouseLeave = () => {
    dragInfo.current.isDragging = false;
    if (boardRef.current) boardRef.current.classList.remove(styles.isDraggingBoard);
  };
  const handleMouseUp = () => {
    dragInfo.current.isDragging = false;
    if (boardRef.current) boardRef.current.classList.remove(styles.isDraggingBoard);
  };
  const handleMouseMove = (e) => {
    if (!dragInfo.current.isDragging) return;
    e.preventDefault();
    const x = e.pageX - boardRef.current.offsetLeft;
    const walk = (x - dragInfo.current.startX) * 1.5;
    boardRef.current.scrollLeft = dragInfo.current.scrollLeft - walk;
  };

  const showError = (msg) => {
    setBoardError(msg);
    setTimeout(() => setBoardError(null), 4000);
  };

  const fetchData = useCallback(async (ignore = false) => {
    await ensureUnassignedColumn();
    let customCols;

    const { data: colsData, error: colsError } = await supabase
      .from('columnas')
      .select('*')
      .order('orden', { ascending: true });

    if (!colsError && colsData) {
      customCols = colsData
        .map((c) => c.nombre)
        .filter((n) => {
          const low = String(n || '').trim().toLowerCase();
          return low && !['sin asignar', 'archivado', 'cancelado', 'cancelado_oculto'].includes(low);
        });
      const colorsMap = {};
      colsData.forEach((c) => {
        if (c.color) colorsMap[c.nombre] = c.color;
      });
      if (!ignore) setColumnColors(colorsMap);
    } else {
      customCols = [...defaultEstados];
    }

    const estadosActuales = [UNASSIGNED_COLUMN, ...customCols, 'Archivado'];
    if (!ignore) setEstados(estadosActuales);

    const { data, error } = await supabase.from('proyectos').select('*');
    if (error || ignore) return;

    const visibleData = (data || []).filter((p) =>
      isUserAssignedToProject(p, { userId, email: userEmail, rol })
    );

    const customSet = new Set(customCols);
    const mapProject = (p) => {
      const fechaUltima = new Date(p.fecha_ultima_actualizacion || p.fecha_creacion);
      const hoy = new Date();
      const dias = Math.floor((hoy - fechaUltima) / (1000 * 60 * 60 * 24));
      return { ...p, telefono: p.cliente_telefono || 'Sin teléfono', dias: dias >= 0 ? dias : 0 };
    };

    const agrupados = estadosActuales.map((estado) => {
      const proyectosEnEstado = visibleData
        .filter((p) => {
          if (estado === UNASSIGNED_COLUMN) {
            if (p.estado === UNASSIGNED_COLUMN) return true;
            if (p.estado === 'Archivado' || isCanceledProjectState(p.estado)) return false;
            if (customSet.has(p.estado)) return false;
            return !isClosedProjectState(p.estado);
          }
          return p.estado === estado;
        })
        .sort((a, b) => (a.orden ?? 999) - (b.orden ?? 999));

      return { estadoOriginal: estado, proyectos: proyectosEnEstado.map(mapProject) };
    });

    if (!ignore) {
      setColumnas(agrupados);
      setCargando(false);
    }
  }, [userId, userEmail, rol]);

  useEffect(() => {
    let ignore = false;
    const initTimer = setTimeout(() => { if (!ignore) fetchData(false); }, 0);

    const handleLocalChange = () => { if (!ignore) fetchData(false); };
    window.addEventListener('globals:proyectos-changed', handleLocalChange);

    const channel = supabase
      .channel(`kanban-realtime-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'proyectos' }, () => { if (!ignore && !mutatingRef.current) fetchData(false); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'columnas' }, () => { if (!ignore && !mutatingRef.current) fetchData(false); })
      .subscribe();

    return () => {
      ignore = true;
      clearTimeout(initTimer);
      window.removeEventListener('globals:proyectos-changed', handleLocalChange);
      supabase.removeChannel(channel);
    };
  }, [fetchData]);

  const isFiltering = Boolean(searchQuery.trim() || quickFilter !== 'todos');

  const visibleColumns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return columnas
      .filter((col) => {
        if (col.estadoOriginal === 'Archivado' && !showArchived && !q) return false;
        return true;
      })
      .map((col) => {
        const proyectos = col.proyectos.filter((p) => {
          if (quickFilter === 'mios') {
            const assigned = (p.encargados || []).some((e) => e.user_id === userId || e.id === userId);
            if (!assigned) return false;
          }
          if (quickFilter === 'atrasados') {
            const isCerrado = (p.estado || '').toLowerCase().includes('cerrado') || p.estado === 'Archivado';
            if (isCerrado || (p.dias || 0) <= 3) return false;
          }
          if (q && !matchesFuzzy(extractSearchableText(p), searchQuery)) return false;
          return true;
        });

        return { ...col, proyectos };
      })
      .filter((col) => !isFiltering || col.proyectos.length > 0);
  }, [columnas, searchQuery, quickFilter, showArchived, isFiltering, userId]);

  const scrollToColumn = (estadoNombre) => {
    if (isFiltering) {
      setSearchQuery('');
      setQuickFilter('todos');
      setTimeout(() => {
        const idx = columnas
          .filter((c) => c.estadoOriginal !== 'Archivado' || showArchived)
          .findIndex((c) => c.estadoOriginal === estadoNombre);
        const target = boardRef.current?.children?.[idx];
        target?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
      }, 60);
      return;
    }

    const idx = visibleColumns.findIndex((c) => c.estadoOriginal === estadoNombre);
    const target = boardRef.current?.children?.[idx];
    target?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
  };

  const encontrarEstadoPorId = (id) => {
    if (estados.includes(id)) return id;
    for (const col of columnas) {
      if (col.proyectos.find((p) => p.id === id)) return col.estadoOriginal;
    }
    return null;
  };

  const generateTitleWithAI = async (projectData) => {
    try {
      const { title } = await apiFetch('/api/ai/generate-title', {
        method: 'POST',
        body: JSON.stringify({
          cliente_empresa: projectData.cliente_empresa,
          cliente_nombre: projectData.cliente_nombre,
          notas: projectData.notas
        })
      });
      return title || `Proyecto - ${projectData.cliente_empresa || 'Nuevo'}`;
    } catch {
      return `Proyecto - ${projectData.cliente_empresa || 'Nuevo'}`;
    }
  };

  const handleAgregarProyectoSubmit = async (nuevoProyectoData) => {
    if (!canEditColumns) return;
    let encargados = nuevoProyectoData.encargados || [];
    const { data: _allEmps } = await supabase.rpc('get_empleados');
    const superusers = (_allEmps || []).filter((e) => {
      const r = (e.rol || '').toLowerCase();
      if (r.includes('master')) return false;
      return r.includes('comercial') || r.includes('operaciones') || r.includes('operativo') || r.includes('producci');
    });

    const newEncargados = [...encargados];
    superusers.forEach((su) => {
      if (!newEncargados.some((e) => e.id === su.id)) {
        newEncargados.push({ id: su.id, user_id: su.id, nombre: su.nombre, rol: su.rol });
      }
    });
    encargados = newEncargados;

    const cleanData = { ...nuevoProyectoData };
    delete cleanData.diasEstimados;

    const nowIso = new Date().toISOString();
    const targetEstado = cleanData.estado || UNASSIGNED_COLUMN;
    if (targetEstado === UNASSIGNED_COLUMN) {
      await ensureUnassignedColumn();
    }
    const nuevoProyecto = {
      ...cleanData,
      estado: targetEstado,
      encargados,
      orden: 999,
      fecha_creacion: nowIso,
      fecha_ultima_actualizacion: nowIso
    };

    const { data, error } = await supabase.from('proyectos').insert([nuevoProyecto]).select('*');
    if (error || !data) {
      showError('Error al crear el proyecto: ' + error?.message);
      return;
    }

    setAddProjectColumnId(null);
    await logAudit(session, 'Creó un proyecto nuevo', {
      proyecto_id: data[0].id,
      titulo: data[0].titulo,
      estado: data[0].estado
    });

    const proyectoInsertado = { ...data[0], dias: 0, telefono: data[0].cliente_telefono || 'Sin teléfono' };
    setColumnas((prev) =>
      prev.map((c) =>
        c.estadoOriginal === proyectoInsertado.estado
          ? { ...c, proyectos: [...c.proyectos, proyectoInsertado] }
          : c
      )
    );

    if (cleanData.titulo === 'Generando título con IA...') {
      generateTitleWithAI(cleanData).then(async (aiTitle) => {
        const { error: updErr } = await supabase.from('proyectos').update({ titulo: aiTitle }).eq('id', proyectoInsertado.id);
        if (!updErr) {
          setColumnas((prevCols) =>
            prevCols.map((col) =>
              col.estadoOriginal === proyectoInsertado.estado
                ? {
                    ...col,
                    proyectos: col.proyectos.map((p) => (p.id === proyectoInsertado.id ? { ...p, titulo: aiTitle } : p))
                  }
                : col
            )
          );
        }
      });
    }
  };

  const persistActiveColumnOrder = async (orderedList) => {
    const activeNames = orderedList.filter((n) => {
      const low = String(n || '').trim().toLowerCase();
      return low && !['sin asignar', 'archivado', 'cancelado', 'cancelado_oculto'].includes(low);
    });
    const results = await Promise.all(
      activeNames.map((nombreCol, idx) =>
        supabase.from('columnas').update({ orden: idx + 1 }).eq('nombre', nombreCol)
      )
    );
    return results.find((r) => r.error)?.error || null;
  };

  const agregarColumnaSubmit = async (nombre, dias_defecto = 7) => {
    if (!canEditColumns) return;
    const cleanName = String(nombre || '').trim();
    if (!cleanName) return;

    const nombreLower = cleanName.toLowerCase();
    if (['sin asignar', 'archivado', 'cancelado', 'cancelado_oculto'].includes(nombreLower)) {
      showError(`"${cleanName}" es un nombre reservado del sistema.`);
      return;
    }
    if (estados.some((est) => est.toLowerCase().trim() === nombreLower)) {
      showError(`Ya existe una columna con el nombre "${cleanName}".`);
      return;
    }

    const customNames = estados.filter((e) => e !== UNASSIGNED_COLUMN && e !== 'Archivado');
    const nextOrden = customNames.length + 1;

    mutatingRef.current = true;
    setIsSaving(true);
    try {
      const { error } = await supabase
        .from('columnas')
        .insert([{ nombre: cleanName, orden: nextOrden, dias_defecto }]);

      if (error) {
        showError('Error al crear la columna: ' + error.message);
        return;
      }

      const nextCustom = [...customNames, cleanName];
      const nextEstados = [UNASSIGNED_COLUMN, ...nextCustom, 'Archivado'];

      setEstados(nextEstados);
      setColumnas((prev) => {
        const archivedCol = prev.find((c) => c.estadoOriginal === 'Archivado');
        const activeCols = prev.filter((c) => c.estadoOriginal !== 'Archivado');
        const updated = [...activeCols, { estadoOriginal: cleanName, proyectos: [] }];
        return archivedCol ? [...updated, archivedCol] : updated;
      });

      const orderErr = await persistActiveColumnOrder(nextCustom);
      if (orderErr) {
        console.warn('[Kanban] Aviso normalizando orden de columnas:', orderErr.message);
      }
      logAudit(session, 'Creó columna del tablero', { columna: cleanName, orden: nextOrden });
    } finally {
      setIsSaving(false);
      mutatingRef.current = false;
      setIsAddColumnOpen(false);
    }
  };

  const handleUpdateColumna = async (oldName, newName) => {
    if (!canEditColumns) return;
    if (oldName === UNASSIGNED_COLUMN || oldName === 'Archivado') return;
    const cleanName = String(newName || '').trim();
    if (!cleanName || cleanName === oldName) return;

    const nombreLower = cleanName.toLowerCase();
    if (['sin asignar', 'archivado', 'cancelado', 'cancelado_oculto'].includes(nombreLower)) {
      showError(`"${cleanName}" es un nombre reservado del sistema.`);
      return;
    }

    const duplicate = estados.some(
      (est) => est !== oldName && est.toLowerCase().trim() === nombreLower
    );
    if (duplicate) {
      showError(`Ya existe una columna llamada "${cleanName}".`);
      return;
    }

    mutatingRef.current = true;
    setIsSaving(true);
    setEstados((prev) => prev.map((e) => (e === oldName ? cleanName : e)));
    setColumnas((prev) =>
      prev.map((c) =>
        c.estadoOriginal === oldName
          ? {
              ...c,
              estadoOriginal: cleanName,
              proyectos: c.proyectos.map((p) => ({ ...p, estado: cleanName }))
            }
          : c
      )
    );

    try {
      const { error: colErr } = await supabase
        .from('columnas')
        .update({ nombre: cleanName })
        .eq('nombre', oldName);

      if (colErr) {
        showError('Error al renombrar columna: ' + colErr.message);
        await fetchData(false);
        return;
      }

      const { error: proyErr } = await supabase
        .from('proyectos')
        .update({ estado: cleanName })
        .eq('estado', oldName);

      if (proyErr) {
        showError('Columna renombrada, pero falló actualizar sus proyectos: ' + proyErr.message);
        await fetchData(false);
        return;
      }

      logAudit(session, 'Renombró columna del tablero', { de: oldName, a: cleanName });
    } finally {
      setIsSaving(false);
      mutatingRef.current = false;
    }
  };

  const handleDeleteColumna = async (nombre) => {
    if (!canEditColumns) return;
    if (nombre === UNASSIGNED_COLUMN || nombre === 'Archivado') return;

    const customRemaining = estados.filter(
      (e) => e !== nombre && e !== UNASSIGNED_COLUMN && e !== 'Archivado'
    );
    const targetCol = columnasRef.current.find((c) => c.estadoOriginal === nombre);
    const proyectosAMover = targetCol?.proyectos || [];

    mutatingRef.current = true;
    setIsSaving(true);
    try {
      await ensureUnassignedColumn();
      // Mover todos los trabajos de esta columna (incluso ocultos/no filtrados) a Sin Asignar
      const { error: moveErr } = await supabase
        .from('proyectos')
        .update({ estado: UNASSIGNED_COLUMN })
        .eq('estado', nombre);

      if (moveErr) {
        showError('No se pudieron reubicar los trabajos a Sin Asignar: ' + moveErr.message);
        return;
      }

      const { error } = await supabase.from('columnas').delete().eq('nombre', nombre);
      if (error) {
        showError('Error al eliminar columna: ' + error.message);
        await fetchData(false);
        return;
      }

      setColumnas((prev) =>
        prev
          .filter((c) => c.estadoOriginal !== nombre)
          .map((c) =>
            c.estadoOriginal === UNASSIGNED_COLUMN && proyectosAMover.length > 0
              ? {
                  ...c,
                  proyectos: [
                    ...c.proyectos,
                    ...proyectosAMover.map((p) => ({ ...p, estado: UNASSIGNED_COLUMN }))
                  ]
                }
              : c
          )
      );

      setEstados((prev) => prev.filter((e) => e !== nombre));

      await persistActiveColumnOrder(customRemaining);
      logAudit(session, 'Eliminó columna del tablero', {
        columna: nombre,
        trabajos_a_sin_asignar: proyectosAMover.length
      });
    } finally {
      setIsSaving(false);
      mutatingRef.current = false;
    }
  };

  const handleDragStart = (event) => {
    const { active } = event;
    const type = active.data.current?.type;

    if (type === 'Column') {
      if (!canEditColumns || active.id === UNASSIGNED_COLUMN || active.id === 'Archivado') return;
      const col = columnas.find((c) => c.estadoOriginal === active.id);
      setColumnaActiva(col);
      return;
    }

    if (type === 'Card') {
      const proyecto = active.data.current?.proyecto;
      setProyectoActivo(proyecto);
      setEstadoOrigenReal(proyecto.estado);
    }
  };

  const handleDragOver = (event) => {
    const { active, over } = event;
    if (!over) return;
    if (active.data.current?.type === 'Column') return;

    const activeId = active.id;
    const overId = over.id;
    if (activeId === overId) return;

    const activeColumn = encontrarEstadoPorId(activeId);
    const overColumn = encontrarEstadoPorId(overId);
    if (!activeColumn || !overColumn) return;

    if (activeColumn !== overColumn) {
      setColumnas((prev) => {
        const nuevasColumnas = prev.map((c) => ({ ...c, proyectos: [...c.proyectos] }));
        const colOrigenIndex = nuevasColumnas.findIndex((c) => c.estadoOriginal === activeColumn);
        const colDestinoIndex = nuevasColumnas.findIndex((c) => c.estadoOriginal === overColumn);

        const activeItems = nuevasColumnas[colOrigenIndex].proyectos;
        const overItems = nuevasColumnas[colDestinoIndex].proyectos;

        const activeIndex = activeItems.findIndex((p) => p.id === activeId);
        const overIndex = overItems.findIndex((p) => p.id === overId);
        if (activeIndex === -1) return prev;

        const proyectoMovido = { ...activeItems[activeIndex], estado: overColumn };
        activeItems.splice(activeIndex, 1);

        const isOverColumn = estados.includes(overId);
        const nuevoIndice = isOverColumn ? overItems.length : overIndex >= 0 ? overIndex : overItems.length;
        overItems.splice(nuevoIndice, 0, proyectoMovido);

        return nuevasColumnas;
      });
    }
  };

  // Drag & Drop 100% libre: sin restricciones para mover columnas ni proyectos
  const handleDragEnd = async (event) => {
    const { active, over } = event;
    setProyectoActivo(null);
    setColumnaActiva(null);

    if (!over) return;
    const type = active.data.current?.type;

    if (type === 'Column') {
      if (!canEditColumns) return;
      const overColName = estados.includes(over.id) ? over.id : encontrarEstadoPorId(over.id);
      if (!overColName || active.id === overColName) return;
      if (
        active.id === UNASSIGNED_COLUMN ||
        overColName === UNASSIGNED_COLUMN ||
        active.id === 'Archivado' ||
        overColName === 'Archivado'
      ) {
        return;
      }

      const customOnly = estados.filter((e) => e !== UNASSIGNED_COLUMN && e !== 'Archivado');
      const oldIndex = customOnly.indexOf(active.id);
      const newIndex = customOnly.indexOf(overColName);
      if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return;

      const nuevosCustom = arrayMove(customOnly, oldIndex, newIndex);
      const nuevosEstados = [UNASSIGNED_COLUMN, ...nuevosCustom, 'Archivado'];

      setEstados(nuevosEstados);
      setColumnas((prev) => {
        const orderMap = new Map(nuevosEstados.map((name, idx) => [name, idx]));
        return [...prev].sort((a, b) => (orderMap.get(a.estadoOriginal) ?? 999) - (orderMap.get(b.estadoOriginal) ?? 999));
      });

      mutatingRef.current = true;
      setIsSaving(true);
      try {
        const orderErr = await persistActiveColumnOrder(nuevosCustom);
        if (orderErr) {
          showError('No se pudo guardar el orden de las columnas: ' + orderErr.message);
          await fetchData(false);
        } else {
          logAudit(session, 'Reordenó columnas del tablero', { orden: nuevosCustom });
        }
      } finally {
        setIsSaving(false);
        mutatingRef.current = false;
      }
      return;
    }

    if (type === 'Card') {
      const colIndex = columnasRef.current.findIndex((c) => c.proyectos.some((p) => p.id === active.id));
      if (colIndex === -1) return;

      const destColumn = columnasRef.current[colIndex].estadoOriginal;
      const cambioDeFase = estadoOrigenReal && estadoOrigenReal !== destColumn;
      const nowIso = new Date().toISOString();

      let proyectosFinales = [...columnasRef.current[colIndex].proyectos];
      // Si se soltó sobre otra tarjeta en la misma columna, reordenar
      if (!cambioDeFase && over.id !== active.id && !estados.includes(over.id)) {
        const oldIdx = proyectosFinales.findIndex((p) => p.id === active.id);
        const newIdx = proyectosFinales.findIndex((p) => p.id === over.id);
        if (oldIdx !== -1 && newIdx !== -1 && oldIdx !== newIdx) {
          proyectosFinales = arrayMove(proyectosFinales, oldIdx, newIdx);
        }
      }

      proyectosFinales = proyectosFinales.map((p, i) => {
        const updated = { ...p, orden: i, estado: destColumn };
        if (p.id === active.id && cambioDeFase) {
          updated.dias = 0;
          updated.fecha_ultima_actualizacion = nowIso;
        }
        return updated;
      });

      setColumnas((prev) => {
        const nuevas = prev.map((c) => ({ ...c, proyectos: [...c.proyectos] }));
        if (nuevas[colIndex]) nuevas[colIndex].proyectos = proyectosFinales;
        return nuevas;
      });

      mutatingRef.current = true;
      setIsSaving(true);
      try {
        const results = await Promise.all(
          proyectosFinales.map((p) => {
            const updateData = { orden: p.orden, estado: p.estado };
            if (p.id === active.id && cambioDeFase) {
              updateData.fecha_ultima_actualizacion = nowIso;
            }
            return supabase.from('proyectos').update(updateData).eq('id', p.id);
          })
        );

        const failed = results.find((r) => r.error);
        if (failed) {
          showError('Error guardando proyecto: ' + failed.error.message);
        } else if (cambioDeFase) {
          const movedCard = proyectosFinales.find((p) => p.id === active.id);
          await logAudit(session, 'Movió proyecto de fase', {
            proyecto_id: active.id,
            titulo: movedCard?.titulo || '',
            nuevo_estado: destColumn,
            origen: estadoOrigenReal
          });
        }
      } finally {
        setIsSaving(false);
        mutatingRef.current = false;
      }
    }
  };

  if (cargando) {
    return (
      <div className={styles.board} style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div style={{ color: 'white', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem' }}>
          <div className={styles.spinner}></div>
          <p style={{ fontWeight: 500 }}>Cargando tablero...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className={styles.stickyHeader}>
        <TopHeader session={session} currentView="tablero" />

        <div className={styles.toolbar}>
          {/* Búsqueda instantánea que trae los resultados al frente sin scroll */}
          <div className={styles.liveSearchWrap}>
            <Search size={16} className={styles.liveSearchIcon} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar proyecto, cliente o encargado..."
            />
            {searchQuery && (
              <button
                type="button"
                className={styles.liveSearchClear}
                onClick={() => setSearchQuery('')}
                title="Limpiar búsqueda"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <button
            type="button"
            className={styles.btnArchive}
            onClick={() => navigate('/trabajos')}
            title="Volver a vista de lista Trabajos"
          >
            <List size={17} />
            <span className={styles.hideOnMobile}>Lista</span>
          </button>

          {canEditColumns && (
            <button
              type="button"
              className={styles.btnQuickAdd}
              onClick={() => setAddProjectColumnId(UNASSIGNED_COLUMN)}
            >
              <Plus size={17} />
              <span className={styles.hideOnMobile}>Trabajo</span>
            </button>
          )}

          {canManageBoard && (
            <>
              <div className={styles.desktopToolbarActions}>
                <button
                  className={`${styles.btnArchive} ${showArchived ? styles.active : ''}`}
                  onClick={() => setShowArchived(!showArchived)}
                >
                  <Archive size={18} />
                  <span className={styles.hideOnMobile}>
                    {showArchived ? 'Ocultar Archivados' : 'Archivados'}
                  </span>
                </button>
                {canEditColumns && (
                  <button
                    className={styles.btnArchive}
                    style={{ color: 'var(--danger)' }}
                    onClick={() => setShowCancelados(true)}
                  >
                    <Trash2 size={18} />
                    <span className={styles.hideOnMobile}>Cancelados</span>
                  </button>
                )}
              </div>
              <div className={styles.mobileToolbarActions}>
                <button className={styles.btnMobileMenu} onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)} title="Menú">
                  <MoreVertical size={20} />
                </button>
                {isMobileMenuOpen && (
                  <div className={styles.mobileToolbarDropdown}>
                    <button onClick={() => { setShowArchived(!showArchived); setIsMobileMenuOpen(false); }}>
                      <Archive size={16} />
                      {showArchived ? 'Ocultar Archivados' : 'Ver Archivados'}
                    </button>
                    {canEditColumns && (
                      <button style={{ color: '#ef4444' }} onClick={() => { setShowCancelados(true); setIsMobileMenuOpen(false); }}>
                        <Trash2 size={16} />
                        Ver Cancelados
                      </button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Barra de filtros rápidos + salto directo a cualquier fase */}
        <div className={styles.quickNavStrip}>
          <button
            type="button"
            className={`${styles.quickPill} ${quickFilter === 'todos' ? styles.pillActive : ''}`}
            onClick={() => setQuickFilter('todos')}
          >
            Todos
          </button>
          <button
            type="button"
            className={`${styles.quickPill} ${quickFilter === 'atrasados' ? styles.pillWarnActive : ''}`}
            onClick={() => setQuickFilter(quickFilter === 'atrasados' ? 'todos' : 'atrasados')}
          >
            <Clock size={12} /> +3 días
          </button>
          {canEditColumns && (
            <button
              type="button"
              className={`${styles.quickPill} ${quickFilter === 'mios' ? styles.pillActive : ''}`}
              onClick={() => setQuickFilter(quickFilter === 'mios' ? 'todos' : 'mios')}
            >
              <User size={12} /> Míos
            </button>
          )}

          <span className={styles.pillDivider} />

          {columnas
            .filter((c) => c.estadoOriginal !== 'Archivado' || showArchived)
            .map((c) => (
              <button
                type="button"
                key={c.estadoOriginal}
                className={styles.quickPill}
                onClick={() => scrollToColumn(c.estadoOriginal)}
              >
                <span>{c.estadoOriginal === UNASSIGNED_COLUMN ? UNASSIGNED_COLUMN : c.estadoOriginal.split(' ')[0]}</span>
                <span className={styles.pillCount}>{c.proyectos.length}</span>
              </button>
            ))}
        </div>
      </div>

      {boardError && (
        <div className={styles.boardError}>
          <span>{boardError}</span>
          <button className={styles.btnCloseError} onClick={() => setBoardError(null)}>
            <X size={16} />
          </button>
        </div>
      )}

      <div className={styles.boardContainer}>
        {isSaving && <div className={styles.savingOverlay}>Guardando...</div>}
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={() => { setProyectoActivo(null); setColumnaActiva(null); }}
        >
          <div
            className={`${styles.board} ${proyectoActivo || columnaActiva ? styles.boardDragging : ''}`}
            ref={boardRef}
            onMouseDown={handleMouseDown}
            onMouseLeave={handleMouseLeave}
            onMouseUp={handleMouseUp}
            onMouseMove={handleMouseMove}
          >
            {visibleColumns.length === 0 && isFiltering ? (
              <div className={styles.emptyFilterBox}>
                <p>No se encontraron proyectos con ese filtro.</p>
                <button
                  type="button"
                  onClick={() => { setSearchQuery(''); setQuickFilter('todos'); }}
                >
                  Mostrar todos
                </button>
              </div>
            ) : (
              <SortableContext items={visibleColumns.map((c) => c.estadoOriginal)} strategy={horizontalListSortingStrategy}>
                {visibleColumns.map((col) => (
                  <KanbanColumn
                    key={col.estadoOriginal}
                    colorBg={columnColors[col.estadoOriginal] || '#f8fafc'}
                    colorText={getTextForBg(columnColors[col.estadoOriginal] || '#f8fafc')}
                    titulo={col.estadoOriginal}
                    cantidad={col.proyectos.length}
                    proyectos={col.proyectos}
                    idEstado={col.estadoOriginal}
                    onAddProject={canEditColumns ? () => setAddProjectColumnId(col.estadoOriginal) : undefined}
                    onCardClick={setProyectoDetalleId}
                    canManageBoard={canEditColumns}
                    onRenameColumn={canEditColumns ? handleUpdateColumna : undefined}
                    onDeleteColumn={canEditColumns ? handleDeleteColumna : undefined}
                  />
                ))}
              </SortableContext>
            )}

            {!isFiltering && canEditColumns && (
              <button className={styles.botonAgregarColumna} onClick={() => setIsAddColumnOpen(true)}>
                <Plus size={20} /> Añadir columna
              </button>
            )}
          </div>

          <DragOverlay>
            {columnaActiva ? (
              <KanbanColumn
                colorBg={columnColors[columnaActiva.estadoOriginal] || '#f8fafc'}
                colorText={getTextForBg(columnColors[columnaActiva.estadoOriginal] || '#f8fafc')}
                titulo={columnaActiva.estadoOriginal}
                cantidad={columnaActiva.proyectos.length}
                proyectos={columnaActiva.proyectos}
                idEstado={columnaActiva.estadoOriginal}
                isOverlay={true}
              />
            ) : proyectoActivo ? (
              <KanbanCard proyecto={proyectoActivo} isOverlay={true} />
            ) : null}
          </DragOverlay>
        </DndContext>

        {isAddColumnOpen && canEditColumns && <AddColumnModal onClose={() => setIsAddColumnOpen(false)} onAdd={agregarColumnaSubmit} />}
        {addProjectColumnId && canEditColumns && (
          <AddProjectModal
            columnaEstado={addProjectColumnId}
            onClose={() => setAddProjectColumnId(null)}
            onAdd={handleAgregarProyectoSubmit}
          />
        )}

        {showCancelados && <CanceladosModal session={session} onClose={() => setShowCancelados(false)} />}

        {proyectoDetalleId && (
          <ProjectDetailModal
            proyectoId={proyectoDetalleId}
            estados={estados}
            session={session}
            onClose={() => setProyectoDetalleId(null)}
            onProjectUpdated={(updatedProject) => {
              const hoy = new Date();
              const fechaUltima = new Date(updatedProject.fecha_ultima_actualizacion || updatedProject.fecha_creacion);
              const dias = Math.floor((hoy - fechaUltima) / (1000 * 60 * 60 * 24));
              const projectWithDias = { ...updatedProject, dias: dias >= 0 ? dias : 0 };

              setColumnas((prev) => {
                const cleaned = prev.map((c) => ({
                  ...c,
                  proyectos: c.proyectos.filter((p) => p.id !== projectWithDias.id)
                }));
                const hasTargetCol = cleaned.some((c) => c.estadoOriginal === projectWithDias.estado);
                const targetColName = hasTargetCol
                  ? projectWithDias.estado
                  : !isClosedProjectState(projectWithDias.estado) && !isCanceledProjectState(projectWithDias.estado)
                    ? UNASSIGNED_COLUMN
                    : null;
                if (!targetColName) return cleaned;
                return cleaned.map((c) =>
                  c.estadoOriginal === targetColName
                    ? { ...c, proyectos: [...c.proyectos, projectWithDias].sort((a, b) => (a.orden ?? 999) - (b.orden ?? 999)) }
                    : c
                );
              });
            }}
            onProjectDeleted={(id) => {
              setColumnas((prev) => prev.map((c) => ({ ...c, proyectos: c.proyectos.filter((p) => p.id !== id) })));
            }}
          />
        )}

      </div>
    </>
  );
}
