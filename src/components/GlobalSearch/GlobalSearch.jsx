import { useState, useEffect, useRef } from 'react';
import { Search, X, Folder, User, DollarSign, FileText } from 'lucide-react';
import { supabase } from '../../supabase';
import { extractSearchableText, scoreFuzzyMatch } from '../../utils/fuzzySearch';
import styles from './GlobalSearch.module.scss';

const cleanNotesPreview = (text) =>
  String(text || '')
    .replace(/\[(WJID:[^\]]+|D[ÍI]AS ESTIMADOS FASE ACTUAL:\s*\d+)\]/gi, '')
    .trim();

const GlobalSearch = ({ onResultClick }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [allProjects, setAllProjects] = useState([]);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const wrapperRef = useRef(null);

  const fetchAllProjects = async () => {
    setLoading(true);
    const { data, error } = await supabase.from('proyectos').select('*');
    if (!error && data) {
      setAllProjects(
        data.map((p) => ({
          ...p,
          _searchText: extractSearchableText(p)
        }))
      );
    }
    setLoading(false);
  };

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleFocus = () => {
    fetchAllProjects();
    if (searchTerm) setIsOpen(true);
  };

  useEffect(() => {
    if (!searchTerm.trim()) {
      setResults([]);
      return;
    }

    setLoading(true);
    const timer = setTimeout(() => {
      const matches = allProjects
        .map((p) => ({ project: p, score: scoreFuzzyMatch(p._searchText, searchTerm) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((item) => item.project);
      setResults(matches);
      setLoading(false);
    }, 120);

    return () => clearTimeout(timer);
  }, [searchTerm, allProjects]);

  return (
    <div className={styles.searchContainer} ref={wrapperRef}>
      <div className={styles.inputWrapper}>
        <Search size={18} className={styles.searchIcon} />
        <input
          type="text"
          placeholder="Buscar proyecto, cliente o nota..."
          value={searchTerm}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onFocus={handleFocus}
          className={styles.searchInput}
        />
        {searchTerm && (
          <button type="button" className={styles.clearBtn} onClick={() => { setSearchTerm(''); setIsOpen(false); }}>
            <X size={16} />
          </button>
        )}
      </div>

      {isOpen && searchTerm.trim() && (
        <div className={styles.dropdown}>
          <div className={styles.dropdownHeader}>
            {loading ? 'Buscando...' : `Resultados (${results.length})`}
          </div>

          <div className={styles.resultsList}>
            {!loading && results.length === 0 && (
              <div className={styles.noResults}>No se encontraron coincidencias para "{searchTerm}"</div>
            )}

            {!loading && results.map((p) => {
              const notasPreview = cleanNotesPreview(p.notas);
              return (
                <div key={p.id} className={styles.resultItem} onClick={() => { setIsOpen(false); onResultClick(p.id); }}>
                  <div className={styles.resultTitle}>
                    <Folder size={16} className={styles.iconBlue} />
                    <span>{p.titulo}</span>
                    <span className={styles.badge}>{p.estado}</span>
                  </div>

                  <div className={styles.resultDetails}>
                    {(p.cliente_empresa || p.cliente_nombre) && (
                      <span className={styles.detailTag}>
                        <User size={12} /> {p.cliente_empresa || p.cliente_nombre}
                      </span>
                    )}
                    {p.precio_venta && (
                      <span className={styles.detailTag}>
                        <DollarSign size={12} /> {Number(p.precio_venta).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}
                      </span>
                    )}
                    {notasPreview && (
                      <span className={styles.detailTag}>
                        <FileText size={12} /> {notasPreview.substring(0, 40)}{notasPreview.length > 40 ? '...' : ''}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default GlobalSearch;
