const sql = require("mssql");

// MSSQL configuration
const dbConfig = {
  user: "ups",
  password: "ups",
  server: "26.14.83.241",
  port: 5899,
  database: "UCSKOMBANNEW",

  options: {
    encrypt: false,
    enableArithAbort: true,
    trustServerCertificate: true // 🔥 IMPORTANT
  },

  connectionTimeout: 30000, // 🔥 increase timeout
  requestTimeout: 30000     // 🔥 increase timeout
};

// Create connection pool
const poolPromise = sql.connect(dbConfig)
  .then(pool => {
    console.log("✅ Connected to MSSQL (Global Pool)");
    return pool;
  })
  .catch(err => {
    console.error("❌ DB Connection Error Details:");
    console.error(err);
    // process.exit(1); // Removing this to see if server stays live
  });

module.exports = { sql, poolPromise };