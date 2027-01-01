const express = require('express');
const mysql = require('mysql2/promise');
const app = express();
app.use(express.json());

const db = mysql.createPool({
  host: process.env.DB_HOST, user: 'root',
  password: process.env.DB_PASSWORD, database: process.env.MYSQL_DATABASE
});

async function init() {
  for (;;) {
    try {
      await db.query(`CREATE TABLE IF NOT EXISTS students(
        id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(100) NOT NULL,
        email VARCHAR(100) NOT NULL, course VARCHAR(100) NOT NULL)`);
      return;
    } catch (e) {
      console.log('Waiting for database:', e.message);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
}

const wrap = fn => (req, res) => fn(req, res).catch(e => {
  console.error(e); res.status(500).json({ error: 'Server error' });
});
const fields = b => [b?.name, b?.email, b?.course];
const valid = b => fields(b).every(v => typeof v === 'string' && v.trim());

app.get('/api/health', (req, res) => res.send('ok'));
app.get('/api/students', wrap(async (req, res) => {
  const [rows] = await db.query('SELECT * FROM students ORDER BY id DESC');
  res.json(rows);
}));
app.post('/api/students', wrap(async (req, res) => {
  if (!valid(req.body)) return res.status(400).json({ error: 'All fields are required' });
  const [r] = await db.query('INSERT INTO students(name,email,course) VALUES(?,?,?)', fields(req.body));
  res.status(201).json({ id: r.insertId });
}));
app.put('/api/students/:id', wrap(async (req, res) => {
  if (!valid(req.body)) return res.status(400).json({ error: 'All fields are required' });
  await db.query('UPDATE students SET name=?,email=?,course=? WHERE id=?', [...fields(req.body), req.params.id]);
  res.json({ ok: true });
}));
app.delete('/api/students/:id', wrap(async (req, res) => {
  await db.query('DELETE FROM students WHERE id=?', [req.params.id]);
  res.json({ ok: true });
}));

init().then(() => app.listen(5000, () => console.log('API on 5000')));
