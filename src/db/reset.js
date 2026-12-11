const fs = require('node:fs');
const path = require('node:path');
const { openDatabase } = require('./schema');
const { seedDatabase } = require('./seed');

const dbPath = path.join(__dirname, '..', '..', 'data', 'inventario_farmacia.sqlite');
for (const suffix of ['', '-wal', '-shm']) {
  const target = `${dbPath}${suffix}`;
  if (fs.existsSync(target)) {
    fs.unlinkSync(target);
  }
}

const db = openDatabase(dbPath);
seedDatabase(db);
console.log('Base de datos reiniciada y poblada con datos de demostracion:', dbPath);
db.close();
