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
import { GoogleGenerativeAI } from '@google/generative-ai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Gemini AI Configuration
const genAI = process.env.GEMINI_API_KEY ? new GoogleGenerativeAI(process.env.GEMINI_API_KEY) : null;
const aiModel = genAI ? genAI.getGenerativeModel({ model: "gemini-1.5-flash" }) : null;

// Supabase Configuration
const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_ANON_KEY || '';
const supabase = (supabaseUrl && supabaseKey) ? createClient(supabaseUrl, supabaseKey) : null;

// --- Configuration & Helpers ---
const SUBJECT_MAPPING: Record<string, string[]> = {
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

/**
 * Normalise les objets provenant de différentes sources (SQL, CSV, Supabase) 
 * pour garantir une structure de réponse constante.
 */
function mapToStandardResponse(row: any) {
  return {
    code_niveau: row['Année'] || row.Année || row.annee || row.Cycle || row.cycle || '',
    matiere: row['Matière'] || row.Matiere || row.matiere || row.subject || '',
    reference_pdf: row['Nom du fichier PDF'] || row.reference_pdf || row.nom_du_fichier_pdf || '',
    lien_direct_drive: row['Lien direct'] || row.lien_direct || row.lien_direct_drive || row.url || '',
    chemin_complet: row['Chemin complet'] || row.chemin_complet || row.path || ''
  };
}

// --- Server Initialization ---

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json());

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

  // On ne prévient que si l'utilisateur a commencé à configurer le SQL
  const isSqlConfigured = !!(config.user && config.database);
  if (!isSqlConfigured) {
    console.info('ℹ️ Source SQL Server non configurée (utilisera Supabase/CSV).');
    if (process.env.NODE_ENV === 'production') {
      console.error('❌ Erreur critique : Configuration SQL manquante en production.');
    }
  }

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
  const csvFileName = process.env.CSV_FILENAME || 'Liens Pdfs de sitetafawakdz - Base de données Tafawak 98.csv';
  const CSV_FILE_PATH = path.join(process.cwd(), csvFileName);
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
        console.info(`ℹ️ CSV local non trouvé à ${CSV_FILE_PATH} (Ignoré car vous utilisez Supabase).`);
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

    const targetLabels = (SUBJECT_MAPPING[matiere] || [matiere]).map(t => t.toLowerCase());

    // Try Supabase first
    if (supabase) {
      try {
        console.log(`🔍 Querying Supabase for subject: ${matiere}`);
        
        // Fetch all rows to handle dynamic column names (matiere/subject/etc)
        // Optimization: Try to filter basic subjects at the DB level first
        const { data, error } = await supabase
          .from('lienspdfs')
          .select('*')
          .or(`matiere.ilike.%${matiere}%,subject.ilike.%${matiere}%,Matière.ilike.%${matiere}%`);

        if (!error && data) {
          console.log(`✅ Loaded ${data.length} rows from Supabase, filtering...`);
          
          const filtered = data.filter((row: any) => {
            const standard = mapToStandardResponse(row);
            const rowMatiere = standard.matiere.toString().toLowerCase().trim();
            const rowPath = standard.chemin_complet.toString().toLowerCase();
            
            return targetLabels.includes(rowMatiere) || 
                   targetLabels.some(label => rowPath.includes(`/${label}/`) || rowPath.endsWith(`/${label}`));
          });

          if (filtered.length > 0) {
            console.log(`✨ Found ${filtered.length} matches in Supabase.`);
            return res.json(filtered.map(mapToStandardResponse));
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
          return res.json(result.recordset.map(mapToStandardResponse));
        }
      }
    } catch (err: any) {
      console.warn(`⚠️ SQL Query failed: ${err.message}.`);
    }

    // Final Fallback to CSV
    console.log(`📂 Searching in CSV for subject: ${matiere}`);
    const filtered = csvData.filter(row => {
      const standard = mapToStandardResponse(row);
      const rowMatiere = standard.matiere.toString().toLowerCase().trim();
      const rowPath = standard.chemin_complet.toString().toLowerCase();
      
      return targetLabels.includes(rowMatiere) || 
             targetLabels.some(label => rowPath.includes(`/${label}/`) || rowPath.endsWith(`/${label}`));
    });

    res.json(filtered.map(mapToStandardResponse));
  });

  // Gemini AI Chat Route (Secured)
  app.post("/api/ai/chat", async (req, res) => {
    const { prompt } = req.body;

    if (!aiModel) {
      return res.status(503).json({ error: "Le service IA n'est pas configuré sur le serveur." });
    }

    if (!prompt) {
      return res.status(400).json({ error: "Le prompt est requis." });
    }

    try {
      console.log(`🤖 AI Request received: ${prompt.substring(0, 50)}...`);
      const result = await aiModel.generateContent(prompt);
      const response = await result.response;
      const text = response.text();
      
      res.json({ message: text });
    } catch (error: any) {
      console.error("❌ Gemini API Error:", error);
      res.status(500).json({ error: "Erreur lors de la génération de la réponse par l'IA." });
    }
  });

  app.get("/api/search", async (req, res) => {
    const query = (req.query.q as string || "").toLowerCase();
    if (query.length < 2) return res.json([]);

    if (supabase) {
      try {
        console.log(`🔍 Supabase global search (optimized): ${query}`);
        // We still need a broad search but we can limit fields or use text search if configured in Supabase
        const { data, error } = await supabase
          .from('lienspdfs')
          .select('*')
          .limit(1000); // Safety limit
        
        if (!error && data && data.length > 0) {
          const filtered = data.filter((row: any) => {
            // Deep search in all values of the object
            const text = JSON.stringify(row).toLowerCase();
            return text.includes(query);
          }).slice(0, 50);

          return res.json(filtered.map(mapToStandardResponse));
        }
      } catch (e) {
        console.warn('Supabase search failed', e);
      }
    }

    const csvResults = csvData.filter(row => {
      const text = JSON.stringify(row).toLowerCase();
      return text.includes(query);
    }).slice(0, 30);

    res.json(csvResults.map(mapToStandardResponse));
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

startServer().catch(err => {
  console.error("❌ Erreur fatale au démarrage du serveur :", err);
});
