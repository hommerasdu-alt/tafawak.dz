import fs from 'fs';
import { parse } from 'csv-parse/sync';
import path from 'path';

const CSV_FILE_PATH = path.join(process.cwd(), 'Liens Pdfs de sitetafawakdz - Base de données Tafawak 98.csv');

function inspectCsv() {
  try {
    if (fs.existsSync(CSV_FILE_PATH)) {
      const fileContent = fs.readFileSync(CSV_FILE_PATH, 'utf-8');
      const csvData = parse(fileContent, {
        columns: true,
        skip_empty_lines: true,
        bom: true
      });
      console.log(`Total records: ${csvData.length}`);
      
      const matieres = new Set();
      csvData.forEach((row: any) => {
        const rowMatiere = row.Matière || row.matiere || row.MATIERE || row.Subject || '';
        matieres.add(rowMatiere);
      });
      
      console.log('Unique "Matière" values:');
      console.log(Array.from(matieres));
      
      console.log('\nSearching for "math" variations:');
      const mathRows = csvData.filter((row: any) => {
        const text = JSON.stringify(row).toLowerCase();
        return text.includes('math') || text.includes('رياضيات');
      });
      console.log(`Found ${mathRows.length} rows containing "math" or "رياضيات"`);
      if (mathRows.length > 0) {
        console.log('Sample math row:');
        console.log(mathRows[0]);
      }
    } else {
      console.error('CSV file not found');
    }
  } catch (err: any) {
    console.error('Error:', err.message);
  }
}

inspectCsv();
