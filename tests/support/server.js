// Starts server.js and sends it requests, for the server tests. No dependencies.
const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const APP_FOLDER = path.join(__dirname, '../..');

function freePort() {
    return new Promise((resolve, reject) => {
        const probe = net.createServer();
        probe.on('error', reject);
        probe.listen(0, '127.0.0.1', () => {
            const port = probe.address().port;
            probe.close(() => resolve(port));
        });
    });
}

// Uses http.request rather than fetch, because fetch tidies up '..' before sending it
function get(port, requestPath, method = 'GET', sentBody) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: requestPath, method, agent: false }, res => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', chunk => body += chunk);
            res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
            res.on('error', reject);
        });
        req.setTimeout(2000, () => req.destroy(new Error('no reply to ' + requestPath)));
        req.on('error', reject);
        req.end(sentBody);
    });
}

// Each test gets its own server, so one that crashes cannot fail the others
async function startServer(t, { env = {}, args = [], onOutput } = {}) {
    const port = await freePort();
    const server = spawn(process.execPath, [...args, 'server.js'], {
        cwd: APP_FOLDER,
        env: { ...process.env, ...env, PORT: String(port) },
        stdio: ['ignore', onOutput ? 'pipe' : 'ignore', onOutput ? 'pipe' : 'ignore']
    });
    if (onOutput) {
        server.stdout.on('data', onOutput);
        server.stderr.on('data', onOutput);
    }
    t.after(() => server.kill());

    for (let attempt = 0; attempt < 100; attempt++) {
        try {
            await get(port, '/GetDeckList');
            return port;
        } catch (err) {
            await new Promise(resolve => setTimeout(resolve, 100));
        }
    }
    throw new Error('server did not start');
}

// Player names carry a checksum that the server verifies (see getPlayerChecksum in server/routes.js)
function signedPlayer(name) {
    let hash = 0;
    for (const character of name) hash = ((hash << 5) - hash + character.charCodeAt(0)) | 0;
    return name + '_' + hash;
}

module.exports = { APP_FOLDER, get, startServer, signedPlayer };
