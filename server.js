require('dotenv').config();
const express = require('express');
const path = require('path');
const session = require('express-session');
const { pool, poolNoDb } = require('./db/connection');

const app = express();
const PORT = process.env.PORT || 3001;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(session({ secret: 'dqes-secret-2025', resave: false, saveUninitialized: false, cookie: { maxAge: 86400000 } }));
app.use((req, res, next) => { res.locals.success = null; res.locals.error = null; res.locals.user = req.session.user || null; next(); });

// ===================== SETUP =====================
app.get('/setup', async (req, res) => {
  const conn = await poolNoDb.getConnection();
  try {
    await conn.query('CREATE DATABASE IF NOT EXISTS DigitalQuizSystem');
    await conn.query('USE DigitalQuizSystem');
    // Drop
    await conn.query('DROP TRIGGER IF EXISTS auto_result');
    await conn.query('DROP TRIGGER IF EXISTS auto_score');
    await conn.query('DROP VIEW IF EXISTS StudentScores');
    const drops = ['Result','Response','Attempt','OptionTbl','Question','Quiz','Student','Admin','LoginUsers','User'];
    for (const t of drops) await conn.query(`DROP TABLE IF EXISTS ${t}`);

    // Create tables
    await conn.query(`CREATE TABLE User (
      user_id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(100) NOT NULL, phone VARCHAR(15), email VARCHAR(100) UNIQUE, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    await conn.query(`CREATE TABLE Student (
      student_id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, department VARCHAR(50),
      FOREIGN KEY (user_id) REFERENCES User(user_id) ON DELETE CASCADE
    )`);
    await conn.query(`CREATE TABLE Admin (
      admin_id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, role VARCHAR(50) DEFAULT 'Instructor',
      FOREIGN KEY (user_id) REFERENCES User(user_id) ON DELETE CASCADE
    )`);
    await conn.query(`CREATE TABLE Quiz (
      quiz_id INT AUTO_INCREMENT PRIMARY KEY, title VARCHAR(200) NOT NULL, total_marks INT NOT NULL DEFAULT 0,
      duration INT DEFAULT 30, admin_id INT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (admin_id) REFERENCES Admin(admin_id) ON DELETE SET NULL
    )`);
    await conn.query(`CREATE TABLE Question (
      question_id INT AUTO_INCREMENT PRIMARY KEY, quiz_id INT NOT NULL, question_text TEXT NOT NULL,
      correct_option_id INT DEFAULT NULL, marks INT DEFAULT 1,
      FOREIGN KEY (quiz_id) REFERENCES Quiz(quiz_id) ON DELETE CASCADE
    )`);
    await conn.query(`CREATE TABLE OptionTbl (
      option_id INT AUTO_INCREMENT PRIMARY KEY, question_id INT NOT NULL, option_text VARCHAR(500) NOT NULL,
      FOREIGN KEY (question_id) REFERENCES Question(question_id) ON DELETE CASCADE
    )`);
    await conn.query(`CREATE TABLE Attempt (
      attempt_id INT AUTO_INCREMENT PRIMARY KEY, student_id INT NOT NULL, quiz_id INT NOT NULL,
      attempt_date DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (student_id) REFERENCES Student(student_id) ON DELETE CASCADE,
      FOREIGN KEY (quiz_id) REFERENCES Quiz(quiz_id) ON DELETE CASCADE
    )`);
    await conn.query(`CREATE TABLE Response (
      response_id INT AUTO_INCREMENT PRIMARY KEY, attempt_id INT NOT NULL, question_id INT NOT NULL,
      selected_option_id INT,
      FOREIGN KEY (attempt_id) REFERENCES Attempt(attempt_id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES Question(question_id) ON DELETE CASCADE
    )`);
    await conn.query(`CREATE TABLE Result (
      result_id INT AUTO_INCREMENT PRIMARY KEY, attempt_id INT NOT NULL UNIQUE, score INT DEFAULT 0,
      total INT DEFAULT 0, status VARCHAR(20) DEFAULT 'Completed',
      CONSTRAINT chk_score CHECK (score >= 0),
      FOREIGN KEY (attempt_id) REFERENCES Attempt(attempt_id) ON DELETE CASCADE
    )`);
    await conn.query(`CREATE TABLE LoginUsers (
      login_id INT AUTO_INCREMENT PRIMARY KEY, username VARCHAR(50) NOT NULL UNIQUE,
      password VARCHAR(255) NOT NULL, full_name VARCHAR(100) NOT NULL, email VARCHAR(100),
      user_type ENUM('student','admin') NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);

    // Triggers
    await conn.query(`CREATE TRIGGER auto_result AFTER INSERT ON Attempt FOR EACH ROW
      BEGIN INSERT INTO Result (attempt_id, score, total) VALUES (NEW.attempt_id, 0, 0); END`);

    // View
    await conn.query(`CREATE VIEW StudentScores AS
      SELECT S.student_id, U.name AS student_name, S.department, Q.title AS quiz_title, R.score, R.total, R.status
      FROM Student S JOIN User U ON S.user_id = U.user_id
      JOIN Attempt A ON S.student_id = A.student_id JOIN Result R ON A.attempt_id = R.attempt_id
      JOIN Quiz Q ON A.quiz_id = Q.quiz_id`);

    // Seed data
    await conn.query(`INSERT INTO User (name, phone, email) VALUES
      ('Raghav Mehta','9876543210','raghav@gmail.com'),('Vedaksh Bhandari','9876543211','vedaksh@gmail.com'),
      ('Priya Sharma','9876543212','priya@gmail.com'),('Dr. Subashini','9876543213','subashini@srm.edu'),
      ('Prof. Kumar','9876543214','kumar@srm.edu'),('Ananya Roy','9876543215','ananya@gmail.com'),
      ('Arjun Singh','9876543216','arjun@gmail.com')`);
    await conn.query(`INSERT INTO Student (user_id, department) VALUES (1,'CSE-DS'),(2,'CSE-DS'),(3,'ECE'),(6,'CSE'),(7,'IT')`);
    await conn.query(`INSERT INTO Admin (user_id, role) VALUES (4,'Professor'),(5,'Assistant Professor')`);
    await conn.query(`INSERT INTO Quiz (title, total_marks, duration, admin_id) VALUES
      ('DBMS Fundamentals',20,30,1),('SQL Mastery',25,45,1),('Data Structures Basics',15,20,2),('Normalization Quiz',10,15,1)`);
    // Questions for Quiz 1
    await conn.query(`INSERT INTO Question (quiz_id, question_text, marks) VALUES
      (1,'What does DBMS stand for?',5),(1,'Which language is used for database queries?',5),
      (1,'What is a primary key?',5),(1,'What is normalization?',5)`);
    // Options for Q1
    await conn.query(`INSERT INTO OptionTbl (question_id, option_text) VALUES
      (1,'Database Management System'),(1,'Digital Base Management'),(1,'Data Backup System'),(1,'Desktop Manager'),
      (2,'SQL'),(2,'HTML'),(2,'CSS'),(2,'Python'),
      (3,'A unique identifier for a row'),(3,'A foreign table'),(3,'A type of index'),(3,'A view'),
      (4,'Reducing redundancy'),(4,'Adding more tables'),(4,'Deleting data'),(4,'Creating backups')`);
    // Set correct options
    await conn.query('UPDATE Question SET correct_option_id = 1 WHERE question_id = 1');
    await conn.query('UPDATE Question SET correct_option_id = 5 WHERE question_id = 2');
    await conn.query('UPDATE Question SET correct_option_id = 9 WHERE question_id = 3');
    await conn.query('UPDATE Question SET correct_option_id = 13 WHERE question_id = 4');
    // Questions for Quiz 2
    await conn.query(`INSERT INTO Question (quiz_id, question_text, marks) VALUES
      (2,'What does SQL stand for?',5),(2,'Which command is used to retrieve data?',5),
      (2,'What is a JOIN?',5),(2,'Which clause filters rows?',5),(2,'What is DDL?',5)`);
    await conn.query(`INSERT INTO OptionTbl (question_id, option_text) VALUES
      (5,'Structured Query Language'),(5,'Simple Query List'),(5,'System Query Logic'),(5,'Standard Queue Language'),
      (6,'SELECT'),(6,'INSERT'),(6,'DROP'),(6,'ALTER'),
      (7,'Combines rows from tables'),(7,'Deletes rows'),(7,'Creates tables'),(7,'Inserts rows'),
      (8,'WHERE'),(8,'FROM'),(8,'INTO'),(8,'SET'),
      (9,'Data Definition Language'),(9,'Data Design Logic'),(9,'Database Delete Language'),(9,'Data Dump Language')`);
    await conn.query('UPDATE Question SET correct_option_id = 17 WHERE question_id = 5');
    await conn.query('UPDATE Question SET correct_option_id = 21 WHERE question_id = 6');
    await conn.query('UPDATE Question SET correct_option_id = 25 WHERE question_id = 7');
    await conn.query('UPDATE Question SET correct_option_id = 29 WHERE question_id = 8');
    await conn.query('UPDATE Question SET correct_option_id = 33 WHERE question_id = 9');
    // Seed attempts & results
    await conn.query(`INSERT INTO Attempt (student_id, quiz_id) VALUES (1,1),(2,1),(3,1),(1,2)`);
    // Responses for attempt 1 (Raghav - Quiz 1 - all correct)
    await conn.query(`INSERT INTO Response (attempt_id, question_id, selected_option_id) VALUES (1,1,1),(1,2,5),(1,3,9),(1,4,13)`);
    await conn.query('UPDATE Result SET score=20, total=20, status="Pass" WHERE attempt_id=1');
    // Responses for attempt 2 (Vedaksh - Quiz 1 - 3/4 correct)
    await conn.query(`INSERT INTO Response (attempt_id, question_id, selected_option_id) VALUES (2,1,1),(2,2,6),(2,3,9),(2,4,13)`);
    await conn.query('UPDATE Result SET score=15, total=20, status="Pass" WHERE attempt_id=2');
    // Responses for attempt 3 (Priya - Quiz 1 - 2/4 correct)
    await conn.query(`INSERT INTO Response (attempt_id, question_id, selected_option_id) VALUES (3,1,2),(3,2,5),(3,3,10),(3,4,13)`);
    await conn.query('UPDATE Result SET score=10, total=20, status="Pass" WHERE attempt_id=3');
    // Attempt 4 (Raghav - Quiz 2)
    await conn.query(`INSERT INTO Response (attempt_id, question_id, selected_option_id) VALUES (4,5,17),(4,6,21),(4,7,25),(4,8,29),(4,9,34)`);
    await conn.query('UPDATE Result SET score=20, total=25, status="Pass" WHERE attempt_id=4');
    // Login users
    await conn.query(`INSERT INTO LoginUsers (username, password, full_name, email, user_type) VALUES
      ('raghav','pass123','Raghav Mehta','raghav@gmail.com','student'),
      ('vedaksh','pass123','Vedaksh Bhandari','vedaksh@gmail.com','student'),
      ('admin','admin123','Dr. Subashini','subashini@srm.edu','admin')`);

    conn.release();
    res.redirect('/?success=Database initialized! All tables, triggers, views, and seed data created.');
  } catch (error) { conn.release(); console.error('Setup error:', error); res.redirect('/?error=Setup failed: ' + encodeURIComponent(error.message)); }
});

// ===================== DASHBOARD =====================
app.get('/', async (req, res) => {
  try {
    const s = req.query.success || null, e = req.query.error || null;
    const [[sc]] = await pool.query('SELECT COUNT(*) AS c FROM Student');
    const [[ac]] = await pool.query('SELECT COUNT(*) AS c FROM Admin');
    const [[qc]] = await pool.query('SELECT COUNT(*) AS c FROM Quiz');
    const [[qnc]] = await pool.query('SELECT COUNT(*) AS c FROM Question');
    const [[atc]] = await pool.query('SELECT COUNT(*) AS c FROM Attempt');
    const [[avg]] = await pool.query('SELECT COALESCE(ROUND(AVG(score),1),0) AS v FROM Result');
    const [[mx]] = await pool.query('SELECT COALESCE(MAX(score),0) AS v FROM Result');
    const [[pass]] = await pool.query("SELECT COUNT(*) AS c FROM Result WHERE status='Pass'");
    const [recent] = await pool.query(`SELECT U.name, Q.title, R.score, R.total, R.status, A.attempt_date
      FROM Result R JOIN Attempt A ON R.attempt_id=A.attempt_id JOIN Student S ON A.student_id=S.student_id
      JOIN User U ON S.user_id=U.user_id JOIN Quiz Q ON A.quiz_id=Q.quiz_id ORDER BY A.attempt_date DESC LIMIT 5`);
    const [topQuizzes] = await pool.query(`SELECT Q.title, COUNT(A.attempt_id) AS attempts, ROUND(AVG(R.score),1) AS avg_score
      FROM Quiz Q LEFT JOIN Attempt A ON Q.quiz_id=A.quiz_id LEFT JOIN Result R ON A.attempt_id=R.attempt_id
      GROUP BY Q.quiz_id ORDER BY attempts DESC LIMIT 5`);
    res.render('dashboard', { stats:{students:sc.c,admins:ac.c,quizzes:qc.c,questions:qnc.c,attempts:atc.c,avgScore:avg.v,maxScore:mx.v,passed:pass.c}, recent, topQuizzes, success:s, error:e, page:'dashboard' });
  } catch(error) {
    res.render('dashboard', { stats:{students:0,admins:0,quizzes:0,questions:0,attempts:0,avgScore:0,maxScore:0,passed:0}, recent:[], topQuizzes:[], success:null, error:'Database not initialized. <a href="/setup" style="color:#60a5fa;">Click here to setup</a>.', page:'dashboard' });
  }
});

// ===================== QUIZZES =====================
app.get('/quizzes', async (req, res) => {
  try {
    const [quizzes] = await pool.query(`SELECT Q.*, A.role AS admin_role, U.name AS admin_name,
      (SELECT COUNT(*) FROM Question WHERE quiz_id=Q.quiz_id) AS q_count,
      (SELECT COUNT(*) FROM Attempt WHERE quiz_id=Q.quiz_id) AS attempt_count
      FROM Quiz Q LEFT JOIN Admin A ON Q.admin_id=A.admin_id LEFT JOIN User U ON A.user_id=U.user_id ORDER BY Q.created_at DESC`);
    const [admins] = await pool.query('SELECT A.admin_id, U.name FROM Admin A JOIN User U ON A.user_id=U.user_id');
    res.render('quizzes', { quizzes, admins, success:req.query.success||null, error:req.query.error||null, page:'quizzes' });
  } catch(e) { res.render('quizzes', { quizzes:[], admins:[], success:null, error:e.message, page:'quizzes' }); }
});
app.post('/quizzes', async (req, res) => {
  try { const {title,total_marks,duration,admin_id}=req.body; await pool.query('INSERT INTO Quiz (title,total_marks,duration,admin_id) VALUES (?,?,?,?)',[title,total_marks,duration,admin_id||null]); res.redirect('/quizzes?success=Quiz created!'); } catch(e) { res.redirect('/quizzes?error='+encodeURIComponent(e.message)); }
});
app.post('/quizzes/delete/:id', async (req, res) => {
  try { await pool.query('DELETE FROM Quiz WHERE quiz_id=?',[req.params.id]); res.redirect('/quizzes?success=Quiz deleted!'); } catch(e) { res.redirect('/quizzes?error='+encodeURIComponent(e.message)); }
});

// ===================== QUESTIONS =====================
app.get('/questions', async (req, res) => {
  try {
    const qid = req.query.quiz_id || null;
    let questions;
    if (qid) { [questions] = await pool.query(`SELECT Q.*, Qz.title AS quiz_title FROM Question Q JOIN Quiz Qz ON Q.quiz_id=Qz.quiz_id WHERE Q.quiz_id=? ORDER BY Q.question_id`,[qid]); }
    else { [questions] = await pool.query('SELECT Q.*, Qz.title AS quiz_title FROM Question Q JOIN Quiz Qz ON Q.quiz_id=Qz.quiz_id ORDER BY Q.quiz_id, Q.question_id'); }
    // Get options for each question
    for (let q of questions) { const [opts] = await pool.query('SELECT * FROM OptionTbl WHERE question_id=?',[q.question_id]); q.options = opts; }
    const [quizzes] = await pool.query('SELECT quiz_id, title FROM Quiz ORDER BY title');
    res.render('questions', { questions, quizzes, selectedQuiz:qid, success:req.query.success||null, error:req.query.error||null, page:'questions' });
  } catch(e) { res.render('questions', { questions:[], quizzes:[], selectedQuiz:null, success:null, error:e.message, page:'questions' }); }
});
app.post('/questions', async (req, res) => {
  try {
    const {quiz_id,question_text,marks,option1,option2,option3,option4,correct_option}=req.body;
    const [qr] = await pool.query('INSERT INTO Question (quiz_id,question_text,marks) VALUES (?,?,?)',[quiz_id,question_text,marks||1]);
    const qid = qr.insertId;
    const opts = [option1,option2,option3,option4].filter(o=>o);
    let correctId = null;
    for (let i=0; i<opts.length; i++) {
      const [or] = await pool.query('INSERT INTO OptionTbl (question_id,option_text) VALUES (?,?)',[qid,opts[i]]);
      if (parseInt(correct_option) === i+1) correctId = or.insertId;
    }
    if (correctId) await pool.query('UPDATE Question SET correct_option_id=? WHERE question_id=?',[correctId,qid]);
    res.redirect('/questions?quiz_id='+quiz_id+'&success=Question added!');
  } catch(e) { res.redirect('/questions?error='+encodeURIComponent(e.message)); }
});
app.post('/questions/delete/:id', async (req, res) => {
  try { await pool.query('DELETE FROM Question WHERE question_id=?',[req.params.id]); res.redirect('/questions?success=Question deleted!'); } catch(e) { res.redirect('/questions?error='+encodeURIComponent(e.message)); }
});

// ===================== STUDENTS =====================
app.get('/students', async (req, res) => {
  try {
    const [students] = await pool.query(`SELECT S.*, U.name, U.email, U.phone,
      (SELECT COUNT(*) FROM Attempt WHERE student_id=S.student_id) AS attempt_count,
      (SELECT COALESCE(ROUND(AVG(R.score),1),0) FROM Attempt A JOIN Result R ON A.attempt_id=R.attempt_id WHERE A.student_id=S.student_id) AS avg_score
      FROM Student S JOIN User U ON S.user_id=U.user_id ORDER BY U.name`);
    res.render('students', { students, success:req.query.success||null, error:req.query.error||null, page:'students' });
  } catch(e) { res.render('students', { students:[], success:null, error:e.message, page:'students' }); }
});
app.post('/students', async (req, res) => {
  try {
    const {name,email,phone,department}=req.body;
    const [ur] = await pool.query('INSERT INTO User (name,email,phone) VALUES (?,?,?)',[name,email||null,phone||null]);
    await pool.query('INSERT INTO Student (user_id,department) VALUES (?,?)',[ur.insertId,department]);
    res.redirect('/students?success=Student added!');
  } catch(e) { res.redirect('/students?error='+encodeURIComponent(e.message)); }
});
app.post('/students/delete/:id', async (req, res) => {
  try { const [s] = await pool.query('SELECT user_id FROM Student WHERE student_id=?',[req.params.id]); if(s.length) await pool.query('DELETE FROM User WHERE user_id=?',[s[0].user_id]); res.redirect('/students?success=Student deleted!'); } catch(e) { res.redirect('/students?error='+encodeURIComponent(e.message)); }
});

// ===================== TAKE QUIZ =====================
app.get('/take-quiz', async (req, res) => {
  try {
    const [quizzes] = await pool.query('SELECT * FROM Quiz ORDER BY title');
    const [students] = await pool.query('SELECT S.student_id, U.name FROM Student S JOIN User U ON S.user_id=U.user_id ORDER BY U.name');
    res.render('take-quiz-select', { quizzes, students, success:req.query.success||null, error:req.query.error||null, page:'take-quiz' });
  } catch(e) { res.render('take-quiz-select', { quizzes:[], students:[], success:null, error:e.message, page:'take-quiz' }); }
});
app.get('/take-quiz/:quizId/:studentId', async (req, res) => {
  try {
    const {quizId,studentId}=req.params;
    const [[quiz]] = await pool.query('SELECT * FROM Quiz WHERE quiz_id=?',[quizId]);
    const [[student]] = await pool.query('SELECT S.*, U.name FROM Student S JOIN User U ON S.user_id=U.user_id WHERE S.student_id=?',[studentId]);
    const [questions] = await pool.query('SELECT * FROM Question WHERE quiz_id=? ORDER BY question_id',[quizId]);
    for (let q of questions) { const [opts] = await pool.query('SELECT * FROM OptionTbl WHERE question_id=?',[q.question_id]); q.options = opts; }
    res.render('take-quiz', { quiz, student, questions, success:null, error:null, page:'take-quiz' });
  } catch(e) { res.redirect('/take-quiz?error='+encodeURIComponent(e.message)); }
});
app.post('/submit-quiz', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const {student_id,quiz_id}=req.body;
    await conn.beginTransaction();
    const [ar] = await conn.query('INSERT INTO Attempt (student_id,quiz_id) VALUES (?,?)',[student_id,quiz_id]);
    const attemptId = ar.insertId;
    const [questions] = await conn.query('SELECT question_id, correct_option_id, marks FROM Question WHERE quiz_id=?',[quiz_id]);
    let score=0, total=0;
    for (const q of questions) {
      const selected = req.body['q_'+q.question_id];
      const selId = selected ? parseInt(selected) : null;
      await conn.query('INSERT INTO Response (attempt_id,question_id,selected_option_id) VALUES (?,?,?)',[attemptId,q.question_id,selId]);
      total += q.marks;
      if (selId && selId === q.correct_option_id) score += q.marks;
    }
    const status = score >= total*0.4 ? 'Pass' : 'Fail';
    await conn.query('UPDATE Result SET score=?, total=?, status=? WHERE attempt_id=?',[score,total,status,attemptId]);
    await conn.commit(); conn.release();
    res.redirect('/results?success=Quiz submitted! Score: '+score+'/'+total+' ('+status+')');
  } catch(e) { await conn.rollback(); conn.release(); res.redirect('/take-quiz?error='+encodeURIComponent(e.message)); }
});

// ===================== RESULTS =====================
app.get('/results', async (req, res) => {
  try {
    const [results] = await pool.query(`SELECT R.*, A.attempt_date, U.name AS student_name, S.department, Q.title AS quiz_title, Q.total_marks
      FROM Result R JOIN Attempt A ON R.attempt_id=A.attempt_id JOIN Student S ON A.student_id=S.student_id
      JOIN User U ON S.user_id=U.user_id JOIN Quiz Q ON A.quiz_id=Q.quiz_id ORDER BY A.attempt_date DESC`);
    res.render('results', { results, success:req.query.success||null, error:req.query.error||null, page:'results' });
  } catch(e) { res.render('results', { results:[], success:null, error:e.message, page:'results' }); }
});

// ===================== USERS DASHBOARD =====================
app.get('/users', async (req, res) => {
  try {
    const [students] = await pool.query(`SELECT S.*, U.name, U.email, U.phone,
      COALESCE(ac.cnt,0) AS attempt_count, COALESCE(ac.avg_score,0) AS avg_score
      FROM Student S JOIN User U ON S.user_id=U.user_id
      LEFT JOIN (SELECT student_id, COUNT(*) AS cnt, ROUND(AVG(R.score),1) AS avg_score FROM Attempt A JOIN Result R ON A.attempt_id=R.attempt_id GROUP BY student_id) ac ON S.student_id=ac.student_id ORDER BY U.name`);
    const [admins] = await pool.query('SELECT A.*, U.name, U.email FROM Admin A JOIN User U ON A.user_id=U.user_id');
    const [logins] = await pool.query('SELECT login_id, username, full_name, email, user_type, created_at FROM LoginUsers ORDER BY created_at DESC');
    res.render('users', { students, admins, logins, success:req.query.success||null, error:req.query.error||null, page:'users' });
  } catch(e) { res.render('users', { students:[], admins:[], logins:[], success:null, error:e.message, page:'users' }); }
});

// ===================== AUTH =====================
app.get('/login', (req, res) => { if(req.session.user) return res.redirect('/users'); res.render('login', {success:req.query.success||null,error:req.query.error||null,page:'login'}); });
app.post('/login', async (req, res) => {
  try {
    const {username,password}=req.body;
    const [u] = await pool.query('SELECT * FROM LoginUsers WHERE username=? AND password=?',[username,password]);
    if(!u.length) return res.redirect('/login?error='+encodeURIComponent('Invalid username or password.'));
    req.session.user = {login_id:u[0].login_id,username:u[0].username,full_name:u[0].full_name,email:u[0].email,user_type:u[0].user_type};
    res.redirect('/users?success=Welcome back, '+encodeURIComponent(u[0].full_name)+'!');
  } catch(e) { res.redirect('/login?error='+encodeURIComponent(e.message)); }
});
app.get('/signup', (req, res) => { if(req.session.user) return res.redirect('/users'); res.render('signup', {success:req.query.success||null,error:req.query.error||null,page:'signup'}); });
app.post('/signup', async (req, res) => {
  try {
    const {full_name,user_type,email,username,password,confirm_password}=req.body;
    if(password!==confirm_password) return res.redirect('/signup?error='+encodeURIComponent('Passwords do not match.'));
    const [ex] = await pool.query('SELECT login_id FROM LoginUsers WHERE username=?',[username]);
    if(ex.length) return res.redirect('/signup?error='+encodeURIComponent('Username already taken.'));
    await pool.query('INSERT INTO LoginUsers (username,password,full_name,email,user_type) VALUES (?,?,?,?,?)',[username,password,full_name,email||null,user_type]);
    res.redirect('/login?success='+encodeURIComponent('Account created! Please sign in.'));
  } catch(e) { res.redirect('/signup?error='+encodeURIComponent(e.message)); }
});
app.get('/logout', (req, res) => { req.session.destroy(); res.redirect('/?success=Logged out.'); });

// ===================== START =====================
app.listen(PORT, () => { console.log(`\n📝 Digital Quiz Evaluation System\n   http://localhost:${PORT}\n   Setup: http://localhost:${PORT}/setup\n`); });
