const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const fetch = require('node-fetch');
require('dotenv').config();
const { MongoClient } = require('mongodb'); // Import MongoClient
const bcrypt = require('bcrypt');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));
app.use(express.json());

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

// MongoDB Connection URI (replace with your actual URI in .env)
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/chat_app';
const DB_NAME = process.env.DB_NAME || 'chat_app'; // Database name

let db; // To hold the connected database instance
let roomsCollection; // Collection for rooms
let usersCollection; // MongoDB collection for users

// In-memory mapping of socket.id to username for active connections
// This is used for `getUsersInRoom` and `private message` functionality.
const activeUsers = {};

// Connect to MongoDB
async function connectDB() {
  try {
    const client = new MongoClient(MONGODB_URI);
    await client.connect();
    db = client.db(DB_NAME);
    roomsCollection = db.collection('rooms');
    usersCollection = db.collection('users'); // Add users collection

    console.log('Connected to MongoDB');

    // Ensure default lobby exists
    const lobby = await roomsCollection.findOne({ name: 'lobby' });
    if (!lobby) {
      await roomsCollection.insertOne({
        name: 'lobby',
        isPrivate: false,
        password: '',
        messages: []
      });
      console.log('Default lobby created in MongoDB.');
    }

  } catch (error) {
    console.error('Error connecting to MongoDB:', error);
    process.exit(1); // Exit if database connection fails
  }
}

// Language options (unchanged)
const LANGUAGE_NAMES = {
  'en': 'English',
  'hi': 'Hindi',
  'es': 'Spanish',
  'fr': 'French',
  'de': 'German',
  'ja': 'Japanese',
  'ko': 'Korean',
  'zh': 'Chinese',
  'ar': 'Arabic',
  'ru': 'Russian'
};

// Translation for input text (unchanged)
app.post('/gemini-translate', async (req, res) => {
  const { text, targetLang } = req.body;

  if (!text || !targetLang) {
    return res.status(400).json({ error: 'Missing text or language' });
  }

  // Don't translate if already in same language
  if (targetLang === 'en') {
    return res.json({ translated: text });
  }

  try {
    const targetLanguageName = LANGUAGE_NAMES[targetLang] || targetLang;

    const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/gemini-2.0-flash-lite:generateContent?key=${GEMINI_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [{
            text: `Translate the following text to ${targetLanguageName}. Respond only with the translation, no explanations:

Text to translate: "${text}"`
          }]
        }]
      })
    });

    const data = await response.json();

    if (data.candidates?.[0]?.content?.parts?.[0]?.text) {
      const translated = data.candidates[0].content.parts[0].text.trim();
      res.json({ translated });
    } else {
      console.error('Gemini translation error:', data);
      res.status(500).json({ error: 'Translation failed' });
    }

  } catch (err) {
    console.error('Gemini translation fetch error:', err);
    res.status(500).json({ error: 'Translation server error' });
  }
});

// Message translation (unchanged)
app.post('/translate-message', async (req, res) => {
  const { text, targetLang } = req.body;

  if (!text || !targetLang) {
    return res.status(400).json({ error: 'Missing text or language' });
  }

  if (targetLang === 'en') {
    return res.json({ translated: text });
  }

  try {
    const targetLanguageName = LANGUAGE_NAMES[targetLang] || targetLang;

    const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/gemini-2.0-flash-lite:generateContent?key=${GEMINI_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [{
            text: `Translate this message to ${targetLanguageName}. Keep the tone and meaning intact. Respond only with the translation:

"${text}"`
          }]
        }]
      })
    });

    const data = await response.json();

    if (data.candidates?.[0]?.content?.parts?.[0]?.text) {
      const translated = data.candidates[0].content.parts[0].text.trim().replace(/"/g, '');
      res.json({ translated });
    } else {
      res.status(500).json({ error: 'Translation failed' });
    }

  } catch (err) {
    console.error('Message translation error:', err);
    res.status(500).json({ error: 'Translation server error' });
  }
});

// Gemini chatbot (unchanged)
app.post('/chatbot', async (req, res) => {
  const userPrompt = req.body.message || 'Say hello!';

  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/gemini-2.0-flash-lite:generateContent?key=${GEMINI_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: userPrompt }] }]
      })
    });

    const data = await response.json();

    if (data.candidates?.[0]?.content?.parts?.[0]?.text) {
      const reply = data.candidates[0].content.parts[0].text;
      res.json({ reply });
    } else if (data.error) {
      return res.status(500).json({ reply: `⚠️ Gemini API error: ${data.error.message}` });
    } else {
      return res.status(500).json({ reply: '⚠️ Gemini returned an unexpected response.' });
    }
  } catch (error) {
    console.error('Gemini fetch error:', error);
    return res.status(500).json({ reply: '⚠️ Internal server error while calling Gemini.' });
  }
});

// User Registration
app.post('/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.json({ success: false, message: 'Username and password required.' });
  }
  const existing = await usersCollection.findOne({ username });
  if (existing) {
    return res.json({ success: false, message: 'Username already exists.' });
  }
  const hashed = await bcrypt.hash(password, 10);
  await usersCollection.insertOne({ username, password: hashed });
  res.json({ success: true });
});

// User Login
app.post('/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.json({ success: false, message: 'Username and password required.' });
  }
  const user = await usersCollection.findOne({ username });
  if (!user) {
    return res.json({ success: false, message: 'Invalid username or password.' });
  }
  const match = await bcrypt.compare(password, user.password);
  if (!match) {
    return res.json({ success: false, message: 'Invalid username or password.' });
  }
  res.json({ success: true });
});

// Socket.io connection handling
io.on('connection', (socket) => {
  let username = 'Anonymous'; // Default username for a new connection
  let currentRoom = 'lobby'; // Default room for the connected socket

  // Set username and join lobby
  socket.on('set username', async (name) => {
    username = name || 'Anonymous';
    socket.username = username; // Store username directly on the socket object for easier lookup
    activeUsers[socket.id] = { username, room: 'lobby' }; // Track active users in memory

    socket.join('lobby');
    currentRoom = 'lobby';

    // Fetch and emit all room names
    const allRooms = await roomsCollection.find({}).project({ name: 1 }).toArray();
    io.emit('room list', allRooms.map(room => room.name));

    // Emit user list for the lobby
    io.to('lobby').emit('user list', getUsersInRoom('lobby'));

    // Load and emit message history for the lobby
    const lobbyData = await roomsCollection.findOne({ name: 'lobby' });
    if (lobbyData && lobbyData.messages) {
      socket.emit('message history', lobbyData.messages);
    }
    console.log(`${username} joined room: lobby`);
  });

  // Check room privacy
  socket.on('check room privacy', async (roomName, callback) => {
    const room = await roomsCollection.findOne({ name: roomName });
    if (room) {
      callback(!!room.isPrivate);
    } else {
      callback(false); // Room doesn't exist, so not private
    }
  });

  // Join a room
  socket.on('join room', async ({ roomName, password }) => {
    const oldRoom = currentRoom; // Get the user's current room before leaving

    socket.leave(oldRoom); // Leave the old room

    let room = await roomsCollection.findOne({ name: roomName });
    const isPrivate = password && password.trim() !== '';

    if (!room) {
      // Create new room if it doesn't exist
      room = {
        name: roomName,
        isPrivate: isPrivate,
        password: password || '',
        messages: [] // Initialize with an empty messages array
      };
      await roomsCollection.insertOne(room);
      console.log(`Room created: ${roomName}, private: ${isPrivate}`);
    } else if (room.isPrivate && room.password !== password) {
      socket.emit('join error', 'Incorrect password for private room');
      socket.join(oldRoom); // Rejoin old room on error
      return;
    }

    socket.join(roomName); // Join the new room
    currentRoom = roomName; // Update the socket's current room
    if (activeUsers[socket.id]) {
      activeUsers[socket.id].room = roomName; // Update in-memory tracking
    }

    // Emit updated room list to all clients
    const allRooms = await roomsCollection.find({}).project({ name: 1 }).toArray();
    io.emit('room list', allRooms.map(r => r.name));

    // Emit updated user lists for both old and new rooms
    io.to(roomName).emit('user list', getUsersInRoom(roomName));
    io.to(oldRoom).emit('user list', getUsersInRoom(oldRoom)); // Update old room's user list

    // Load and emit message history for the newly joined room
    const newRoomData = await roomsCollection.findOne({ name: roomName });
    if (newRoomData && newRoomData.messages) {
      socket.emit('message history', newRoomData.messages);
    }
    console.log(`${username} joined room: ${roomName}`);
  });

  // Handle chat messages
  socket.on('chat message', async (msg) => {
    if (!currentRoom) return; // Should not happen if set username or join room was successful

    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const message = {
      user: msg.user || username, // Use the socket's stored username
      text: msg.text,
      time,
      originalLang: msg.lang || 'en'
    };

    // Store message in MongoDB
    await roomsCollection.updateOne(
      { name: currentRoom },
      { $push: { messages: message } }
    );

    // Emit message to the room
    io.to(currentRoom).emit('chat message', message);

    // Handle Gemini responses if in 'gemini-room'
    if (currentRoom === 'gemini-room') {
      try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/gemini-2.0-flash-lite:generateContent?key=${GEMINI_API_KEY}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: msg.text }] }]
          })
        });

        const data = await response.json();
        const replyText = data.candidates?.[0]?.content?.parts?.[0]?.text || "🤖 Gemini could not respond.";
        const geminiMessage = {
          user: 'Gemini Bot 🤖',
          text: replyText,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          originalLang: 'en'
        };

        // Store Gemini's message in MongoDB
        await roomsCollection.updateOne(
          { name: 'gemini-room' },
          { $push: { messages: geminiMessage } }
        );

        io.to('gemini-room').emit('chat message', geminiMessage);
      } catch (err) {
        console.error('Gemini error:', err);
        const errorMessage = {
          user: 'Gemini Bot 🤖',
          text: '⚠️ Failed to contact Gemini API.',
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          originalLang: 'en'
        };
        await roomsCollection.updateOne(
          { name: 'gemini-room' },
          { $push: { messages: errorMessage } }
        );
        io.to('gemini-room').emit('chat message', errorMessage);
      }
    }
  });

  // Handle private messages
  socket.on('private message', ({ toUser, text }) => {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const fromUser = username;

    // Find the target socket ID from activeUsers
    const targetSocketId = Object.keys(activeUsers).find(id => activeUsers[id].username === toUser);

    if (targetSocketId) {
      io.to(targetSocketId).emit('private message', {
        from: fromUser,
        text,
        time
      });
      // Optionally, send a confirmation to the sender
      socket.emit('private message status', { success: true, message: `Private message sent to ${toUser}.` });
    } else {
      socket.emit('private message status', { success: false, message: `User ${toUser} not found or offline.` });
    }
  });

  // Handle disconnect
  socket.on('disconnect', () => {
    console.log(`${username} disconnected from room: ${currentRoom}`);
    delete activeUsers[socket.id]; // Remove from in-memory active users
    io.to(currentRoom).emit('user list', getUsersInRoom(currentRoom));
  });

  // Add handler for message history request
  socket.on('request message history', async (roomName) => {
    const roomData = await roomsCollection.findOne({ name: roomName });
    if (roomData && roomData.messages) {
      socket.emit('message history', roomData.messages);
    } else {
      socket.emit('message history', []);
    }
  });
});

// Helper function to get usernames in a specific room from activeUsers
function getUsersInRoom(roomName) {
  return Object.values(activeUsers)
    .filter(user => user.room === roomName)
    .map(user => user.username);
}

// Start the server after connecting to MongoDB
connectDB().then(() => {
  server.listen(3000, () => {
    console.log('Server running on http://localhost:3000');
  });
}).catch(err => {
  console.error('Failed to start server due to MongoDB connection error:', err);
  process.exit(1);
});