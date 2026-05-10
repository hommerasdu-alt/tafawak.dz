import 'dotenv/config';
import fs from 'fs';
import { parse } from 'csv-parse/sync';
import path from 'path';
import { createClient } from '@supabase/supabase-js';

// Supabase Configuration
const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_ANON_KEY || '';

if (!supabaseUrl || !supabaseKey) {
  console.error('❌ Erreur : SUPABASE_URL ou SUPABASE_ANON_KEY manquant dans le fichier .env');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

const csvFileName = process.env.CSV_FILENAME || 'Liens Pdfs de sitetafawakdz - Base de données Tafawak 98.csv';
const CSV_FILE_PATH = path.join(process.cwd(), csvFileName);

async function migrate() {
  try {
    if (!fs.existsSync(CSV_FILE_PATH)) {
      console.error(`❌ Fichier CSV introuvable : ${CSV_FILE_PATH}`);
      return;
    }

    console.log('📖 Lecture du fichier CSV...');
    const fileContent = fs.readFileSync(CSV_FILE_PATH, 'utf-8');
    const records = parse(fileContent, {
      columns: true,
      skip_empty_lines: true,
      bom: true
    });

    console.log(`📊 ${records.length} enregistrements trouvés. Préparation de la migration...`);

    // Normalisation des données pour la table Supabase
    const formattedData = records.map((row: any) => ({
      annee: row['Année'] || row.Année || row.annee || '',
      matiere: row['Matière'] || row.Matiere || row.matiere || '',
      reference_pdf: row['Nom du fichier PDF'] || row.reference_pdf || '',
      url: row['Lien direct'] || row.lien_direct || row.url || '',
      chemin_complet: row['Chemin complet'] || row.chemin_complet || ''
    }));

    console.log('🚀 Envoi vers Supabase (table "lienspdfs")...');

    // Insertion par lots (batch) de 100 pour éviter les erreurs de timeout
    const batchSize = 100;
    for (let i = 0; i < formattedData.length; i += batchSize) {
      const batch = formattedData.slice(i, i + batchSize);
      const { error } = await supabase.from('lienspdfs').insert(batch);

      if (error) throw error;
      console.log(`✅ Lot ${Math.floor(i / batchSize) + 1} envoyé (${i + batch.length}/${formattedData.length})`);
    }

    console.log('✨ Migration terminée avec succès !');
  } catch (err: any) {
    console.error('❌ Erreur lors de la migration :', err.message);
  }
}

migrate();