// Live updates: the /Auto connections, and telling everyone on them who did what.
'use strict';

const hashmap = require('../hashmap-2.0.4/hashmap');

/////////////////////////////////
//http://www.smartjava.org/content/html5-server-sent-events-angularjs-nodejs-and-expressjs
var openConnections = new hashmap.HashMap();

function removeResFromConnections(playerName, res) {
    console.log('AUTO  REMOVE  FROM CONNECTIONS', playerName);

    if (openConnections.has(playerName)) {
        console.log('AUTO  REMOVE  FROM CONNECTIONS have player', playerName);
        openConnections.remove(playerName);
    }
    console.log(openConnections.keys().length);
}

// simple route to register the clients
function addClientConnection(playerName, res, req) {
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

    if (!openConnections.has(playerName)) {
        // push this res object to our global variable
        //console.log('two');
        openConnections.set(playerName, res);
        console.log('AUTO adding player ', playerName);
        //openConnections.push(res);
    } else {
        console.log('AUTO have player ', playerName);

    }

    // When the request is closed, e.g. the browser window
    // is closed. We search through the open connections
    // array and remove this connection.
    //console.log('three');
    req.on("close", function() { removeResFromConnections(playerName, res); });
};

function takeClientConnection(playerName, res, req) {
    removeResFromConnections(playerName, res);
}

var broadcastChangeIndex  = 0;
function broadcastChange(playerActivity, playerName) {
    // we walk through each connection
    openConnections.forEach(function(resp,name) {
        console.log(name);
        resp.write('id:' + (++broadcastChangeIndex) + '\n');
        var clone = JSON.parse(JSON.stringify(playerActivity));
        clone.player = playerName;
        resp.write('data:' + JSON.stringify(clone) + '\n\n');
    });

}

module.exports = { addClientConnection, takeClientConnection, broadcastChange };
