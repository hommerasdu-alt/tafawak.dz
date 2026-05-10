import 'dotenv/config';
import express from 'express';
import sql from 'mssql';
import cors from 'cors';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { parse } from 'csv-parse/sync';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

  // Supabase Configuration
const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_ANON_KEY || '';
const supabase = (supabaseUrl && supabaseKey) ? createClient(supabaseUrl, supabaseKey) : null;

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json());

  // Test Supabase endpoint
  app.get('/api/test-supabase', async (req, res) => {
    if (!supabase) {
      return res.status(500).json({ 
        status: 'error', 
        message: 'Supabase client not initialized. Check your environment variables.',
        env: {
          hasUrl: !!supabaseUrl,
          hasKey: !!supabaseKey
        }
      });
    }

    try {
      console.log('🧪 Testing Supabase connection...');
      const { data, error, count } = await supabase
        .from('lienspdfs')
        .select('*', { count: 'exact', head: true })
        .limit(1);

      if (error) {
        return res.status(500).json({ 
          status: 'error', 
          message: error.message,
          details: error
        });
      }

      // Also try to list columns by fetching one row fully
      const { data: rows, error: rowError } = await supabase
        .from('lienspdfs')
        .select('*')
        .limit(1);

      return res.json({ 
        status: 'success', 
        message: 'Successfully connected to Supabase!',
        tableCount: count,
        sampleRow: rows && rows.length > 0 ? rows[0] : null,
        columns: rows && rows.length > 0 ? Object.keys(rows[0]) : []
      });
    } catch (err: any) {
      return res.status(500).json({ 
        status: 'error', 
        message: err.message 
      });
    }
  });

  // Stats endpoint for PDF counts
  app.get('/api/stats', async (req, res) => {
    try {
      let data: any[] = [];
      if (supabase) {
        console.log('📊 Fetching stats from Supabase...');
        const { data: supaData, error } = await supabase
          .from('lienspdfs')
          .select('Cycle, Année, Matière');
        
        if (error) {
          console.warn('⚠️ Supabase stats error:', error.message);
        } else {
          data = supaData || [];
        }
      }

      // If Supabase failed or returned nothing, try CSV
      if (data.length === 0 && csvData.length > 0) {
        console.log('📊 Using CSV for stats fallback...');
        data = csvData;
      }

      console.log(`📊 Processing ${data.length} rows for stats...`);
      
      const statsMap = data.reduce((acc: any, row: any) => {
        const cycle = row.Cycle || row.cycle || 'Inconnu';
        const annee = row['Année'] || row.Année || row.annee || 'Inconnu';
        const matiere = row['Matière'] || row.Matiere || row.matiere || 'Inconnu';
        
        const key = `${cycle}|${annee}|${matiere}`;
        if (!acc[key]) {
          acc[key] = { cycle, annee, matiere, count: 0 };
        }
        acc[key].count++;
        return acc;
      }, {});

      const result = Object.values(statsMap).sort((a: any, b: any) => {
        if (a.cycle !== b.cycle) return a.cycle.localeCompare(b.cycle);
        if (a.annee !== b.annee) return a.annee.localeCompare(b.annee);
        return a.matiere.localeCompare(b.matiere);
      });

      res.json(result);
    } catch (err: any) {
      console.error('❌ Stats error:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  // Logging middleware
  app.use((req, res, next) => {
    if (req.url.startsWith('/api')) {
      console.log(`[API Request] ${req.method} ${req.url}`);
    }
    next();
  });

  // SQL Server Configuration
  const config = {
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    server: process.env.DB_SERVER || 'localhost',
    database: process.env.DB_NAME,
    options: {
      encrypt: process.env.DB_ENCRYPT === 'true',
      trustServerCertificate: true,
      connectTimeout: 30000 // 30 seconds timeout
    }
  };

  let pool: sql.ConnectionPool | null = null;

  async function getPool() {
    if (!pool) {
      const serverHost = process.env.DB_SERVER || 'localhost';
      
      if (serverHost === 'localhost' || serverHost === '127.0.0.1') {
        console.warn('⚠️ ATTENTION : DB_SERVER est "localhost". L\'application tourne dans le cloud et ne peut pas accéder à votre base de données locale directement.');
        console.info('💡 Pour tester localement, utilisez une IP publique ou un tunnel (ngrok).');
      }
      
      try {
        console.log(`📡 Tentative de connexion : ${serverHost} -> ${config.database}`);
        pool = await sql.connect(config);
        console.log('✅ Connexion SQL Server réussie !');
      } catch (err: any) {
        console.error('❌ Échec de connexion SQL :', err.message);
        
        if (err.message.includes('getaddrinfo')) {
          console.error(`👉 Erreur de résolution : L'hôte "${serverHost}" est introuvable. Vérifiez l'adresse dans vos variables d'environnement.`);
        } else if (err.message.includes('ETIMEDOUT')) {
          console.error(`👉 Timeout : Le serveur "${serverHost}" ne répond pas. Vérifiez le pare-feu (Port 1433).`);
        }
        
        pool = null; 
        return null;
      }
    }
    return pool;
  }

  // CSV Data loading
  const CSV_FILE_PATH = path.join(process.cwd(), 'Liens Pdfs de sitetafawakdz - Base de données Tafawak 98.csv');
  let csvData: any[] = [];

  function loadCsvData() {
    try {
      if (fs.existsSync(CSV_FILE_PATH)) {
        const fileContent = fs.readFileSync(CSV_FILE_PATH, 'utf-8');
        csvData = parse(fileContent, {
          columns: true,
          skip_empty_lines: true,
          bom: true
        });
        console.log(`✅ Loaded ${csvData.length} records from CSV fallback.`);
      } else {
        console.warn(`⚠️ CSV fallback file not found at ${CSV_FILE_PATH}`);
      }
    } catch (err: any) {
      console.error('❌ Failed to load CSV data:', err.message);
    }
  }

  // Load CSV on start
  loadCsvData();

  // API Routes
  app.get('/api/sujets/:matiere', async (req, res) => {
    const { matiere } = req.params;
    if (!matiere) {
      return res.status(400).json({ error: "Le paramètre 'matiere' est manquant." });
    }

    const subjectMapping: Record<string, string[]> = {
      'arabic': ['arabe', 'ar', 'اللغة العربية', 'عربية'],
      'french': ['fr', 'french', 'اللغة الفرنسية', 'فرنسية'],
      'english': ['eng', 'en', 'english', 'اللغة الإنجليزية', 'انجليزية'],
      'islamic': ['islam', 'islamic', 'التربية الإسلامية', 'العلوم الإسلامية', 'اسلامية'],
      'history_geo': ['hist', 'histoire', 'history', 'جغرافيا', 'تاريخ'],
      'civic': ['civic', 'hist', 'التربية المدنية', 'مدنية'],
      'science': ['science', 'sci', 'علوم', 'العلوم الطبيعية'],
      'primary_science': ['science', 'sci', 'التربية العلمية', 'علمية'],
      'physics': ['physique', 'ph', 'فيزياء', 'الفيزياء'],
      'informatics': ['info', 'informatique', 'إعلام آلي', 'اعلام'],
      'amazigh': ['tamazigh', 'amazigh', 'الأمازيغية', 'امازيغية'],
      'art': ['dessin', 'art', 'فنية', 'رسم'],
      'music': ['musique', 'music', 'موسيقية', 'موسيقى'],
      'math': ['math', 'maths', 'الرياضيات', 'رياضيات'],
      'philosophy': ['phil', 'philosophie', 'philosophy', 'فلسفة'],
      'accounting': ['compta', 'comptabilité', 'accounting', 'محاسبة'],
      'law': ['droit', 'law', 'قانون'],
      'economy': ['eco', 'economie', 'economy', 'إقتصاد', 'اقتصاد'],
      'technology': ['tech', 'technologie', 'technology', 'تكنولوجيا']
    };

    const targetLabels = (subjectMapping[matiere] || [matiere]).map(t => t.toLowerCase());

    // Try Supabase first
    if (supabase) {
      try {
        console.log(`🔍 Querying Supabase for subject: ${matiere}`);
        
        // Fetch all rows to handle dynamic column names (matiere/subject/etc)
        const { data, error } = await supabase
          .from('lienspdfs')
          .select('*');

        if (!error && data && data.length > 0) {
          console.log(`✅ Loaded ${data.length} rows from Supabase, filtering...`);
          
          const filtered = data.filter((row: any) => {
            const rowMatiere = (
              row['Matière'] || row.Matiere || row.matiere || 
              row.mati_re || row.subject || row.Subject || ''
            ).toString().toLowerCase().trim();
            
            const rowPath = (
              row['Chemin complet'] || row.chemin_complet || row.path || row.Path || ''
            ).toString().toLowerCase();

            const matchSubject = rowMatiere === matiere.toLowerCase() || targetLabels.includes(rowMatiere);
            const matchPath = targetLabels.some(label => rowPath.includes(`/${label}`) || rowPath.includes(`/${label}/`));
            
            return matchSubject || matchPath;
          });

          if (filtered.length > 0) {
            console.log(`✨ Found ${filtered.length} matches in Supabase.`);
            const mapped = filtered.map((row: any) => ({
              code_niveau: row['Cycle'] || row.Cycle || row['Année'] || row.Année || '',
              matiere: row['Matière'] || row.Matiere || row.matiere || '',
              reference_pdf: row['Nom du fichier PDF'] || row.reference_pdf || '',
              lien_direct_drive: row['Lien direct'] || row.lien_direct || '',
              chemin_complet: row['Chemin complet'] || row.chemin_complet || ''
            }));
            return res.json(mapped);
          }
        }
        
        if (error) {
          console.warn(`⚠️ Supabase Query error: ${error.message}`);
        } else {
          console.log(`ℹ️ No results in Supabase for ${matiere}`);
        }
      } catch (err: any) {
        console.warn(`⚠️ Supabase connection failed: ${err.message}`);
      }
    }

    // Try SQL second (deprecated but kept as secondary fallback)
    try {
      const conn = await getPool();
      if (conn) {
        console.log(`🔍 Fetching from SQL Server for subject: ${matiere}`);
        const result = await conn.request()
          .input('matiere', sql.NVarChar, matiere)
          .query("SELECT code_niveau, matiere, reference_pdf, [Lien direct] AS lien_direct_drive FROM Liens_Pdfs__sitetafawakdz WHERE matiere = @matiere");
        
        if (result.recordset && result.recordset.length > 0) {
          return res.json(result.recordset);
        }
      }
    } catch (err: any) {
      console.warn(`⚠️ SQL Query failed: ${err.message}.`);
    }

    // Final Fallback to CSV
    console.log(`📂 Searching in CSV for subject: ${matiere}`);
    const filtered = csvData.filter(row => {
      const rowMatiere = (row.Matière || row.matiere || row.MATIERE || row.Subject || '').toLowerCase().trim();
      const rowPath = (row['Chemin complet'] || row.chemin_complet || '').toLowerCase();
      
      const matchSubject = rowMatiere === matiere.toLowerCase() || targetLabels.includes(rowMatiere);
      const matchPath = targetLabels.some(label => rowPath.includes(`/${label}`) || rowPath.includes(`/${label}/`));
      
      return matchSubject || matchPath;
    });

    const mapped = filtered.map(row => ({
      code_niveau: row.Cycle || row.Cycle || row.cycle || row.Année || row.annee || '',
      matiere: row.Matière || row.matiere || '',
      reference_pdf: row['Nom du fichier PDF'] || row.reference_pdf || '',
      lien_direct_drive: row['Lien direct'] || row.lien_direct_drive || '',
      chemin_complet: row['Chemin complet'] || row.chemin_complet || ''
    }));

    res.json(mapped);
  });

  app.get("/api/search", async (req, res) => {
    const query = (req.query.q as string || "").toLowerCase();
    if (query.length < 2) return res.json([]);

    if (supabase) {
      try {
        console.log(`🔍 Supabase global search: ${query}`);
        const { data, error } = await supabase
          .from('lienspdfs')
          .select('*');
        
        if (!error && data && data.length > 0) {
          const filtered = data.filter((row: any) => {
             const text = JSON.stringify(row).toLowerCase();
             return text.includes(query);
          }).slice(0, 50);

          const mapped = filtered.map((row: any) => ({
            code_niveau: row['Cycle'] || row.Cycle || row['Année'] || row.Année || '',
            matiere: row['Matière'] || row.Matiere || row.matiere || '',
            reference_pdf: row['Nom du fichier PDF'] || row.reference_pdf || '',
            lien_direct_drive: row['Lien direct'] || row.lien_direct || '',
            chemin_complet: row['Chemin complet'] || row.chemin_complet || ''
          }));
          return res.json(mapped);
        }
      } catch (e) {
        console.warn('Supabase search failed', e);
      }
    }

    const csvResults = csvData.filter(row => {
      const text = JSON.stringify(row).toLowerCase();
      return text.includes(query);
    }).slice(0, 30);

    const mappedCsv = csvResults.map(row => ({
      code_niveau: row.Cycle || row.Cycle || row.cycle || row.Année || row.annee || '',
      matiere: row.Matière || row.matiere || '',
      reference_pdf: row['Nom du fichier PDF'] || row.reference_pdf || '',
      lien_direct_drive: row['Lien direct'] || row.lien_direct_drive || '',
      chemin_complet: row['Chemin complet'] || row.chemin_complet || ''
    }));

    res.json(mappedCsv);
  });

  // Catch-all for unknown /api routes to prevent Vite HTML fallback
  app.all('/api/*', (req, res) => {
    res.status(404).json({ error: `Route API non trouvée: ${req.method} ${req.url}` });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
