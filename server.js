const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec, spawn } = require('child_process');

const PORT = 3000;
const testcasesPath = path.join(__dirname, 'testcases.json');
let testcases = {};

function loadTestcases() {
  try {
    testcases = JSON.parse(fs.readFileSync(testcasesPath, 'utf8'));
  } catch (e) {
    console.error("Could not load testcases.json:", e);
  }
}
loadTestcases();

const server = http.createServer((req, res) => {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET' && req.url === '/') {
    try {
      const html = fs.readFileSync(path.join(__dirname, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(html);
    } catch(e) {
      res.writeHead(404);
      res.end('index.html not found');
    }
    return;
  }

  // GET /problem/:id
  if (req.method === 'GET' && req.url.startsWith('/problem/')) {
    const id = req.url.split('/')[2];
    loadTestcases(); // reload in case it changed
    if (testcases[id] && testcases[id].description) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ description: testcases[id].description }));
    } else {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: "Description not found." }));
    }
    return;
  }

  if (req.method === 'POST' && req.url === '/submit') {
    let body = '';
    req.on('data', chunk => {
      body += chunk.toString();
    });
    req.on('end', () => {
      try {
        const { problemId, code } = JSON.parse(body);
        if (!testcases[problemId]) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'Error', message: 'No test cases found for this problem.' }));
          return;
        }

        const problem = testcases[problemId];
        const cases = problem.cases;

        const sessionId = Date.now() + Math.floor(Math.random()*1000);
        const cppFile = path.join(__dirname, `temp_${sessionId}.cpp`);
        const exeFile = path.join(__dirname, `temp_${sessionId}.out`);
        
        fs.writeFileSync(cppFile, code);

        exec(`g++ ${cppFile} -o ${exeFile}`, (error, stdout, stderr) => {
          if (error) {
            if(fs.existsSync(cppFile)) fs.unlinkSync(cppFile);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ status: 'Compile Error', details: stderr }));
            return;
          }

          let passed = 0;
          let failedCase = null;
          let i = 0;

          function runNextCase() {
            if (i >= cases.length || failedCase) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              if (failedCase) {
                res.end(JSON.stringify({ status: 'Wrong Answer', passed, total: cases.length, failedCase }));
              } else {
                res.end(JSON.stringify({ status: 'Accepted', passed, total: cases.length }));
              }
              // Cleanup
              if(fs.existsSync(cppFile)) fs.unlinkSync(cppFile);
              if(fs.existsSync(exeFile)) fs.unlinkSync(exeFile);
              return;
            }

            const tc = cases[i];
            const child = spawn(exeFile);
            
            let output = '';
            let errOutput = '';
            
            child.stdout.on('data', data => output += data.toString());
            child.stderr.on('data', data => errOutput += data.toString());
            
            const timeout = setTimeout(() => {
              child.kill();
              failedCase = { input: tc.input, expected: tc.expected, actual: "Time Limit Exceeded" };
              runNextCase();
            }, 2000);

            child.on('close', exitCode => {
              clearTimeout(timeout);
              if (failedCase) return; // already failed due to timeout
              if (exitCode !== 0) {
                failedCase = { input: tc.input, expected: tc.expected, actual: "Runtime Error" };
                runNextCase();
                return;
              }
              
              const actual = output.trim();
              const expected = tc.expected.trim();
              if (actual !== expected) {
                failedCase = { input: tc.input, expected, actual };
              } else {
                passed++;
              }
              i++;
              runNextCase();
            });

            child.stdin.write(tc.input);
            child.stdin.end();
          }

          runNextCase();
        });

      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'Error', message: 'Invalid JSON body' }));
      }
    });
  }
});

server.listen(PORT, () => {
  console.log(`Judge API is running on http://localhost:${PORT}`);
});
