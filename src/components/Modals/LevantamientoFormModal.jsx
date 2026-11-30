import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../../supabase';
import { X, FileText, Camera, Download, Save, Trash2, AlertTriangle, Upload } from 'lucide-react';
import styles from './Modals.module.scss';
import jsPDF from 'jspdf';
import { isImageFile, prepareImageFile } from '../../utils/safeImageUpload';
import CameraCaptureModal from '../Common/CameraCaptureModal';
import { logAudit } from '../../utils/audit';
import { formatDateVE, formatDateTimeVE } from '../../utils/kanbanRules';

export default function LevantamientoFormModal({ proyecto, onClose, onProjectUpdated, session }) {
  const [formData, setFormData] = useState({
    cliente: proyecto.cliente_empresa || '',
    contacto: proyecto.cliente_nombre || '',
    telefono: proyecto.cliente_telefono || '',
    responsableGlobals: (proyecto.encargados || []).map(e => e.nombre).join(', ') || '',
    motivo: '',
    fechaEntrega: proyecto.fecha_entrega ? proyecto.fecha_entrega.split('T')[0] : '',
    responsableMedidas: '',
    descripcion: proyecto.notas || '',
    imagenUrl: null,
    imagenFile: null
  });

  const [empleados, setEmpleados] = useState([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const getDaysDiff = (dateString) => {
    if (!dateString) return null;
    const today = new Date();
    today.setHours(0,0,0,0);
    const target = new Date(dateString + 'T00:00:00');
    const diffTime = target - today;
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  };

  useEffect(() => {
    async function fetchEmpleados() {
      const { data, error } = await supabase.rpc('get_empleados');
      if (!error && data) setEmpleados(data.filter(e => !e.rol?.toLowerCase().includes('master')));
    }
    fetchEmpleados();
  }, []);

  const handleChange = (e) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const processSelectedImage = async (rawFile) => {
    if (!rawFile) return;
    if (!isImageFile(rawFile)) {
      setErrorMsg('Selecciona una imagen válida (JPG, PNG o WEBP).');
      setTimeout(() => setErrorMsg(''), 4000);
      return;
    }
    setUploadingImage(true);
    try {
      const processed = await prepareImageFile(rawFile, {
        maxSizeMB: 0.6,
        maxWidthOrHeight: 1200
      });
      const previewUrl = URL.createObjectURL(processed);
      setFormData((prev) => {
        if (prev.imagenUrl && prev.imagenUrl.startsWith('blob:')) {
          try { URL.revokeObjectURL(prev.imagenUrl); } catch {}
        }
        return {
          ...prev,
          imagenFile: processed,
          imagenUrl: previewUrl
        };
      });
    } catch (err) {
      console.error('Error procesando foto de levantamiento:', err);
      setErrorMsg('No se pudo procesar la foto. Intenta de nuevo.');
      setTimeout(() => setErrorMsg(''), 4000);
    } finally {
      setUploadingImage(false);
    }
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await processSelectedImage(file);
  };

  const handleSave = async (conFechaLevantamiento = true) => {
    if (!formData.responsableGlobals || !formData.responsableMedidas || !formData.fechaEntrega) {
      setErrorMsg('Por favor completa Responsables y Fecha de Entrega.');
      setTimeout(() => setErrorMsg(''), 4000);
      return;
    }

    const daysDiff = getDaysDiff(formData.fechaEntrega);
    if (daysDiff !== null && daysDiff < 6) {
      setErrorMsg('No se permiten proyectos con un plazo menor a 6 días. Por favor, selecciona una fecha más lejana.');
      setTimeout(() => setErrorMsg(''), 4000);
      return;
    }
    
    let finalNotas = formData.descripcion;

    const updateData = {
      cliente_empresa: formData.cliente,
      cliente_nombre: formData.contacto,
      cliente_telefono: formData.telefono,
      notas: finalNotas,
    };
    
    if (formData.fechaEntrega) updateData.fecha_entrega = formData.fechaEntrega;
    if (conFechaLevantamiento) updateData.levantamiento_fecha = new Date().toISOString();

    // Registrar al encargado de levantamiento en el proyecto para disparar su notificación
    if (formData.responsableMedidas) {
      const emp = empleados.find(
        (e) =>
          e.id === formData.responsableMedidas ||
          (e.nombre && e.nombre.toLowerCase() === formData.responsableMedidas.toLowerCase()) ||
          (e.email && e.email.toLowerCase() === formData.responsableMedidas.toLowerCase())
      );
      if (emp) {
        const currentEncs = Array.isArray(proyecto.encargados) ? [...proyecto.encargados] : [];
        const exists = currentEncs.some(
          (e) => (e.user_id || e.id) === emp.id || (e.email && emp.email && e.email.toLowerCase() === emp.email.toLowerCase())
        );
        if (!exists) {
          currentEncs.push({
            user_id: emp.id,
            id: emp.id,
            nombre: emp.nombre || emp.email,
            email: emp.email,
            rol: emp.rol || 'Levantamiento',
            telefono: emp.telefono || '',
            es_levantamiento: true
          });
          updateData.encargados = currentEncs;
        }
      }
    }

    const { error } = await supabase.from('proyectos').update(updateData).eq('id', proyecto.id);
    if (!error) {
      if (onProjectUpdated) {
        onProjectUpdated({ ...proyecto, ...updateData });
      }
      logAudit(session, 'Guardó Hoja de Levantamiento', { proyecto_id: proyecto.id, titulo: proyecto.titulo });
      if (conFechaLevantamiento) onClose();
    }
  };

  const updateMateriales = async (mats) => {
    const isAllBought = mats.length > 0 && mats.every(m => m.comprado);
    const { error } = await supabase.from('proyectos').update({ materiales: mats, materiales_comprados: isAllBought }).eq('id', proyecto.id);
    if (!error) {
      onProjectUpdated({ ...proyecto, materiales: mats, materiales_comprados: isAllBought });
    }
  };

  const handleExportPDF = async () => {
    const doc = new jsPDF();
    let yPos = 20;
    
    // Título
    doc.setFontSize(18);
    doc.setFont("helvetica", "bold");
    doc.text("HOJA DE LEVANTAMIENTO DE TRABAJO", 105, yPos, { align: "center" });
    
    yPos += 15;
    doc.setFontSize(11);
    doc.setFont("helvetica", "normal");

    const addLine = (label, text) => {
      doc.setFont("helvetica", "bold");
      doc.text(`${label}:`, 20, yPos);
      doc.setFont("helvetica", "normal");
      doc.text(text || '___________________', 70, yPos);
      yPos += 10;
    };

    addLine("Cliente", formData.cliente);
    addLine("Persona Contacto", formData.contacto);
    addLine("Teléfono", formData.telefono);
    addLine("Responsable Global's", formData.responsableGlobals);
    addLine("Responsable Medidas", formData.responsableMedidas);
    addLine("Fecha de Entrega", formatDateVE(formData.fechaEntrega));
    addLine("Motivo del Trabajo", formData.motivo);
    
    yPos += 5;
    doc.setFont("helvetica", "bold");
    doc.text("Materiales Requeridos:", 20, yPos);
    yPos += 7;
    doc.setFont("helvetica", "normal");
    const textMats = (proyecto.materiales || []).map(m => `- ${m.nombre} (${m.comprado ? 'Comprado' : 'Pendiente'})`).join('\n');
    const splitMateriales = doc.splitTextToSize(textMats || '___________________', 170);
    doc.text(splitMateriales, 20, yPos);
    yPos += splitMateriales.length * 7 + 5;

    doc.setFont("helvetica", "bold");
    doc.text("Descripción / Observaciones:", 20, yPos);
    yPos += 7;
    doc.setFont("helvetica", "normal");
    const splitDesc = doc.splitTextToSize(formData.descripcion || '___________________', 170);
    doc.text(splitDesc, 20, yPos);
    yPos += splitDesc.length * 7 + 5;

    if (formData.imagenUrl) {
      if (yPos > 200) {
        doc.addPage();
        yPos = 20;
      }
      doc.setFont("helvetica", "bold");
      doc.text("Gráfica / Evidencia:", 20, yPos);
      yPos += 10;
      
      // Necesitamos cargar la imagen para jsPDF
      const img = new Image();
      img.src = formData.imagenUrl;
      await new Promise((resolve) => {
        img.onload = () => {
          doc.addImage(img, 'JPEG', 20, yPos, 160, 100);
          resolve();
        };
      });
    }

    doc.save(`Levantamiento_${formData.cliente || 'Proyecto'}.pdf`);
    
    // Guardar al exportar
    await handleSave(true);
  };

  const urgenciaMatch = formData.descripcion.match(/\[URGENCIA APROBADA POR:\s*(.*?)\]/);
  const urgenciaNombre = urgenciaMatch ? urgenciaMatch[1] : null;

  const modalContent = (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={e => e.stopPropagation()} style={{ maxWidth: '750px', position: 'relative' }}>
        <button 
          onClick={onClose}
          style={{
            position: 'absolute', top: '1.5rem', right: '1.5rem',
            background: 'transparent', border: 'none', color: '#94a3b8',
            cursor: 'pointer', padding: '0.5rem', borderRadius: '50%',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 0.2s'
          }}
          onMouseOver={(e) => { e.currentTarget.style.color = '#ef4444'; e.currentTarget.style.background = '#fee2e2'; }}
          onMouseOut={(e) => { e.currentTarget.style.color = '#94a3b8'; e.currentTarget.style.background = 'transparent'; }}
        >
          <X size={24} />
        </button>
        
        {errorMsg && (
          <div style={{ background: '#fee2e2', color: '#b91c1c', padding: '0.75rem', borderRadius: '0.5rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
            <AlertTriangle size={18} />
            {errorMsg}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '1rem', paddingRight: '2rem', marginBottom: '2rem' }}>
          <FileText size={32} style={{ color: '#F29718', marginTop: '0.2rem' }} />
          <div>
            <h2 style={{ margin: 0, color: '#4C5664', fontSize: '1.5rem', fontWeight: 600 }}>Hoja de Levantamiento</h2>
            <p style={{ margin: '0.25rem 0 0 0', color: '#64748b', fontSize: '0.95rem' }}>Llene los datos del levantamiento para guardar o exportar el documento.</p>
          </div>
        </div>
        
        {urgenciaNombre && (
          <div style={{ backgroundColor: '#fef2f2', padding: '1rem', border: '1px solid #FECACA', marginBottom: '1.5rem', borderRadius: '4px' }}>
            <h4 style={{ margin: '0 0 0.5rem 0', color: '#991b1b', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <AlertTriangle size={18} /> Urgencia de Entrega Aprobada
            </h4>
            <p style={{ margin: 0, fontSize: '0.9rem', color: '#7f1d1d' }}>
              Esta hoja fue marcada con un plazo de entrega muy corto. Aprobado por: <strong>{urgenciaNombre}</strong>
            </p>
          </div>
        )}
        
        {proyecto.levantamiento_fecha && (
          <div style={{ background: '#ecfdf5', border: '1px solid #10b981', color: '#047857', padding: '0.75rem 1rem', borderRadius: '8px', marginBottom: '1.5rem', fontWeight: 500, fontSize: '0.9rem' }}>
            ✅ Llenada el: {formatDateTimeVE(proyecto.levantamiento_fecha)}
          </div>
        )}

        <div className={styles.formGrid}>
          
          <div className={styles.formGroup}>
            <label>Cliente</label>
            <input type="text" name="cliente" value={formData.cliente} onChange={handleChange} />
          </div>
          <div className={styles.formGroup}>
            <label>Persona Contacto</label>
            <input type="text" name="contacto" value={formData.contacto} onChange={handleChange} />
          </div>
          
          <div className={styles.formGroup}>
            <label>Teléfono</label>
            <input type="text" name="telefono" value={formData.telefono} onChange={handleChange} />
          </div>
          <div className={styles.formGroup}>
            <label>Responsable Global's</label>
            <select name="responsableGlobals" value={formData.responsableGlobals} onChange={handleChange}>
              <option value="">Seleccione...</option>
              {empleados.map(emp => (
                <option key={emp.id} value={emp.nombre || emp.email}>{emp.nombre || emp.email}</option>
              ))}
              {formData.responsableGlobals && !empleados.some(e => (e.nombre || e.email) === formData.responsableGlobals) && (
                <option value={formData.responsableGlobals}>{formData.responsableGlobals}</option>
              )}
            </select>
          </div>
          
          <div className={styles.formGroup}>
            <label>Responsable de Medidas</label>
            <select name="responsableMedidas" value={formData.responsableMedidas} onChange={handleChange}>
              <option value="">Seleccione...</option>
              {empleados.map(emp => (
                <option key={emp.id} value={emp.nombre || emp.email}>{emp.nombre || emp.email}</option>
              ))}
            </select>
          </div>
          <div className={styles.formGroup}>
            <label>Fecha de Entrega (Aprox) {formData.fechaEntrega ? `(${formatDateVE(formData.fechaEntrega)})` : ''}</label>
            <input type="date" name="fechaEntrega" value={formData.fechaEntrega} onChange={handleChange} min={new Date(new Date().setDate(new Date().getDate() + 6)).toISOString().split('T')[0]} />
          </div>

          <div className={`${styles.formGroup} ${styles.fullWidth}`}>
            <label>Motivo del Trabajo</label>
            <input type="text" name="motivo" value={formData.motivo} onChange={handleChange} />
          </div>

          <div className={`${styles.formGroup} ${styles.fullWidth}`}>
            <label>Materiales Requeridos (Sincronizado con Proyecto)</label>
            <div className={styles.checklist} style={{ marginBottom: '1rem', background: '#FAF9F6', padding: '1rem', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              {(proyecto.materiales || []).map((mat, index) => (
                <label key={index} className={styles.checkItem}>
                  <input 
                    type="checkbox" 
                    checked={mat.comprado || false}
                    onChange={(e) => {
                      const mats = [...(proyecto.materiales || [])];
                      mats[index] = { ...mats[index], comprado: e.target.checked };
                      updateMateriales(mats);
                    }}
                  />
                  <span className={mat.comprado ? styles.checkedText : ''}>{mat.nombre}</span>
                  <button className={styles.btnDeleteMat} onClick={(e) => {
                    e.preventDefault();
                    const mats = (proyecto.materiales || []).filter((_, i) => i !== index);
                    updateMateriales(mats);
                  }}><Trash2 size={14}/></button>
                </label>
              ))}
              <div className={styles.addMaterialBox}>
                <input 
                  type="text" 
                  placeholder="Añadir material y presionar Enter..."
                  id="levantamiento-mat"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (e.target.value.trim()) {
                        const mats = [...(proyecto.materiales || []), { nombre: e.target.value.trim(), comprado: false }];
                        updateMateriales(mats);
                        e.target.value = '';
                      }
                    }
                  }}
                />
              </div>
            </div>
          </div>

          <div className={`${styles.formGroup} ${styles.fullWidth}`}>
            <label>Descripción / Observaciones (Sincronizado con Proyecto)</label>
            <textarea name="descripcion" value={formData.descripcion} onChange={handleChange} rows="3" />
          </div>

          <div className={`${styles.formGroup} ${styles.fullWidth}`}>
            <label>Gráfica / Foto del Lugar para el PDF</label>
            
            {proyecto.archivos && proyecto.archivos.filter(a => a.url.match(/\.(jpeg|jpg|gif|png|webp)/i)).length > 0 && (
              <div style={{ display: 'flex', gap: '0.5rem', overflowX: 'auto', marginBottom: '1rem', paddingBottom: '0.5rem' }}>
                {proyecto.archivos.filter(a => a.url.match(/\.(jpeg|jpg|gif|png|webp)/i)).map((arch, idx) => (
                  <div 
                    key={idx} 
                    onClick={() => setFormData(prev => ({ ...prev, imagenUrl: arch.url }))}
                    style={{ 
                      minWidth: '80px', height: '80px', borderRadius: '8px', overflow: 'hidden', cursor: 'pointer',
                      border: formData.imagenUrl === arch.url ? '3px solid #F29718' : '1px solid #e2e8f0',
                      opacity: formData.imagenUrl === arch.url ? 1 : 0.6
                    }}
                  >
                    <img src={arch.url} alt="Archivo" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setShowCamera(true)}
                  disabled={uploadingImage}
                  style={{
                    flex: 1,
                    minWidth: '150px',
                    height: '42px',
                    padding: '0 0.9rem',
                    borderRadius: '4px',
                    border: 'none',
                    background: '#F29718',
                    color: '#FFFFFF',
                    fontWeight: 700,
                    fontSize: '0.9rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.45rem',
                    cursor: uploadingImage ? 'wait' : 'pointer'
                  }}
                >
                  <Camera size={17} />
                  <span>{uploadingImage ? 'Procesando...' : 'Tomar foto'}</span>
                </button>

                <label
                  style={{
                    flex: 1,
                    minWidth: '150px',
                    height: '42px',
                    padding: '0 0.9rem',
                    borderRadius: '4px',
                    border: '1px solid #C9D0DC',
                    background: '#FFFFFF',
                    color: '#4C5664',
                    fontWeight: 700,
                    fontSize: '0.9rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.45rem',
                    cursor: uploadingImage ? 'wait' : 'pointer'
                  }}
                >
                  <Upload size={17} />
                  <span>Galería / Archivo</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    style={{ display: 'none' }}
                    disabled={uploadingImage}
                  />
                </label>
              </div>

              {formData.imagenUrl ? (
                <div style={{ position: 'relative', display: 'inline-block', alignSelf: 'flex-start' }}>
                  <img
                    src={formData.imagenUrl}
                    alt="Gráfica del levantamiento"
                    style={{ maxWidth: '100%', maxHeight: '260px', borderRadius: '6px', border: '1px solid #E3E6EC', display: 'block' }}
                  />
                  <button
                    type="button"
                    onClick={() => setFormData((prev) => ({ ...prev, imagenUrl: null, imagenFile: null }))}
                    style={{
                      position: 'absolute',
                      top: '0.45rem',
                      right: '0.45rem',
                      height: '28px',
                      padding: '0 0.55rem',
                      borderRadius: '4px',
                      border: 'none',
                      background: 'rgba(18, 35, 64, 0.85)',
                      color: '#FFFFFF',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.25rem'
                    }}
                  >
                    <Trash2 size={13} /> Quitar
                  </button>
                </div>
              ) : (
                <div style={{ padding: '1.25rem', border: '1px dashed #C9D0DC', borderRadius: '6px', textAlign: 'center', background: '#FAF9F6', color: '#78869C', fontSize: '0.88rem' }}>
                  Toma una foto del lugar o selecciona una imagen de la galería para incluirla en el PDF.
                </div>
              )}
            </div>
          </div>
        </div>

        <div className={styles.actions}>
          <button className={styles.btnCancel} onClick={onClose}>Cancelar</button>
          <button className={styles.btnSubmit} onClick={() => handleSave()} style={{ background: '#1E9453' }}>
            <Save size={18} /> Guardar Hoja
          </button>
          <button className={styles.btnSubmit} onClick={handleExportPDF} style={{ background: '#4C5664' }}>
            <Download size={18} /> Exportar PDF
          </button>
        </div>
      </div>
          {showCamera && (
        <CameraCaptureModal
          title="Foto del levantamiento"
          maxWidthOrHeight={1200}
          onCapture={(file) => processSelectedImage(file)}
          onClose={() => setShowCamera(false)}
        />
      )}
    </div>
  );

  return createPortal(modalContent, document.body);
}
