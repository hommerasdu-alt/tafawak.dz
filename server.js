import 'dotenv/config';
import express from 'express';
import sql from 'mssql';
import cors from 'cors';

const app = express();
app.use(cors()); // Autorise votre site web à parler au serveur
app.use(express.json());

// Configuration de votre base de données SQL Server
const config = {
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    server: process.env.DB_SERVER,
    database: process.env.DB_NAME,
    options: {
        encrypt: false,             // Mettre à true si vous êtes sur Azure
        trustServerCertificate: true // Important pour le développement local
    }
};

// Création d'un pool de connexion global
const poolPromise = sql.connect(config)
    .then(pool => {
        console.log('Connecté à SQL Server');
        return pool;
    })
    .catch(err => {
        console.error('Échec de la connexion à la base de données ! Erreur: ', err);
        // On ne retourne rien pour que la promesse reste en état d'échec ou on throw
        throw err;
    });

// Route de test pour vérifier la connectivité
app.get('/api/test-db', async (req, res) => {
    try {
        const pool = await poolPromise;
        if (!pool) throw new Error("Pool de connexion non disponible");
        
        const result = await pool.request().query('SELECT @@VERSION as version');
        res.json({ 
            status: "Success", 
            message: "La communication avec SQL Server fonctionne parfaitement !", 
            sqlVersion: result.recordset[0].version 
        });
    } catch (err) {
        res.status(500).json({ status: "Error", message: "Échec de la connexion", error: err.message });
    }
});

// Route pour récupérer tous les liens PDF d'une matière (ex: islam)
app.get('/api/sujets/:matiere', async (req, res) => {
    const { matiere } = req.params;

    if (!matiere) {
        return res.status(400).json({ error: "Le paramètre 'matiere' est manquant." });
    }

    try {
        const pool = await poolPromise;
        if (!pool) throw new Error("La connexion à la base de données n'est pas établie.");

        let result = await pool.request()
            .input('matiere', sql.NVarChar, matiere)
            .query("SELECT code_niveau, matiere, reference_pdf, [Lien direct] AS lien_direct_drive FROM Liens_Pdfs__sitetafawakdz WHERE matiere = @matiere");
        
        res.json(result.recordset);
    } catch (err) {
        res.status(500).json({ error: "Erreur SQL : " + err.message });
    }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Le serveur backend tourne sur http://localhost:${PORT}`);
});