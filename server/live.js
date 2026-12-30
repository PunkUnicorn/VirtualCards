// Live updates: the /Auto connections, and telling everyone on them who did what.
'use strict';

/////////////////////////////////
//http://www.smartjava.org/content/html5-server-sent-events-angularjs-nodejs-and-expressjs

// Each open connection's reply, and the name of the player it belongs to. A player can have several: going from
// the lobby to the game, the new page can connect before the old one has disconnected.
const openConnections = new Map();

function removeConnection(playerName, res) {
    openConnections.delete(res);
    console.log('AUTO removed connection for', playerName, '- open connections:', openConnections.size);
}

// simple route to register the clients
function addClientConnection(playerName, res, req, onClose = () => {}) {
    // set timeout as high as possible
    const fiveMINS = 5 * 60 * 1000;
    req.socket.setTimeout(fiveMINS);

    // send headers for event-stream connection
    // see spec for more information
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive'
    });
    res.write('\n');

    openConnections.set(res, playerName);
    console.log('AUTO adding player ', playerName);

    // When the browser window is closed, remove this connection only
    req.on("close", function() {
        removeConnection(playerName, res);
        onClose();
    });
};

// Stops live updates to every page this player has open
function takeClientConnection(playerName, res, req) {
    openConnections.forEach(function(name, openRes) {
        if (name === playerName) removeConnection(name, openRes);
    });
}

var broadcastChangeIndex  = 0;
function broadcastChange(playerActivity, playerName) {
    // we walk through each connection
    openConnections.forEach(function(name, resp) {
        console.log(name);
        resp.write('id:' + (++broadcastChangeIndex) + '\n');
        var clone = JSON.parse(JSON.stringify(playerActivity));
        clone.player = playerName;
        resp.write('data:' + JSON.stringify(clone) + '\n\n');
    });

}

// Every game page answers this with /StillHere. See presence.js
function askWhoIsThere() {
    openConnections.forEach((name, res) => res.write('event:areYouThere\ndata:?\n\n'));
}

module.exports = { askWhoIsThere, addClientConnection, takeClientConnection, broadcastChange };
