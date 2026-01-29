document.addEventListener('DOMContentLoaded', () => {
    const socket = io();

    const usernameInput = document.getElementById('usernameInput');
    const setUsernameBtn = document.getElementById('setUsername');
    const messageInput = document.getElementById('messageInput');
    const sendButton = document.getElementById('sendButton');
    const messagesDiv = document.getElementById('messages');
    const userListDiv = document.getElementById('userList');
    const roomListDiv = document.getElementById('roomList');
    const roomNameInput = document.getElementById('roomNameInput');
    const roomPasswordInput = document.getElementById('roomPasswordInput');
    const joinRoomBtn = document.getElementById('joinRoomBtn');
    const currentRoomSpan = document.getElementById('currentRoom');
    const privateMessageInput = document.getElementById('privateMessageInput');
    const privateMessageRecipient = document.getElementById('privateMessageRecipient');
    const sendPrivateMessageBtn = document.getElementById('sendPrivateMessageBtn');
    const chatBotInput = document.getElementById('chatBotInput');
    const chatBotResponseDiv = document.getElementById('chatBotResponse');
    const sendChatBotMessageBtn = document.getElementById('sendChatBotMessageBtn');
    const translateInput = document.getElementById('translateInput');
    const translateTargetLang = document.getElementById('translateTargetLang');
    const translateButton = document.getElementById('translateButton');
    const translatedOutput = document.getElementById('translatedOutput');
    const languageSelect = document.getElementById('languageSelect');

    let currentUsername = '';
    let currentRoom = 'lobby'; // Track current room on client side

    // Helper to display messages
    function displayMessage(user, text, time, isPrivate = false) {
        const item = document.createElement('div');
        item.classList.add('message-item');
        if (isPrivate) {
            item.classList.add('private-message');
            item.innerHTML = `<strong>(Private) ${user}</strong> <span class="time">${time}</span>: ${text}`;
        } else {
            item.innerHTML = `<strong>${user}</strong> <span class="time">${time}</span>: ${text}`;
        }
        messagesDiv.appendChild(item);
        messagesDiv.scrollTop = messagesDiv.scrollHeight; // Auto-scroll to the latest message
    }

    // Handle initial username setting
    setUsernameBtn.addEventListener('click', () => {
        const username = usernameInput.value.trim();
        if (username) {
            currentUsername = username;
            socket.emit('set username', username);
            document.getElementById('usernameSection').style.display = 'none';
            document.getElementById('chatSection').style.display = 'block';
            currentRoomSpan.textContent = 'lobby'; // Initial room
        }
    });

    // Handle sending chat messages
    sendButton.addEventListener('click', () => {
        const text = messageInput.value.trim();
        if (text) {
            socket.emit('chat message', { user: currentUsername, text: text, lang: languageSelect.value });
            messageInput.value = ''; // Clear input
        }
    });

    // Handle sending private messages
    sendPrivateMessageBtn.addEventListener('click', () => {
        const recipient = privateMessageRecipient.value.trim();
        const text = privateMessageInput.value.trim();
        if (recipient && text) {
            socket.emit('private message', { toUser: recipient, text: text });
            privateMessageInput.value = '';
            // Display sent private message in sender's chat for confirmation
            displayMessage(`You (to ${recipient})`, text, new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), true);
        } else {
            alert('Please enter a recipient and a message.');
        }
    });

    // Handle joining rooms
    joinRoomBtn.addEventListener('click', () => {
        const roomName = roomNameInput.value.trim();
        const roomPassword = roomPasswordInput.value.trim();

        if (roomName) {
            // First, check if the room exists and is private
            socket.emit('check room privacy', roomName, (isPrivate) => {
                if (isPrivate && !roomPassword) {
                    alert('This is a private room. Please enter a password.');
                    return;
                }
                socket.emit('join room', { roomName: roomName, password: roomPassword });
                currentRoom = roomName; // Update client-side tracking
                currentRoomSpan.textContent = roomName; // Update UI
                messagesDiv.innerHTML = ''; // Clear messages on room change
            });
        }
    });

    // Handle sending messages to chatbot
    sendChatBotMessageBtn.addEventListener('click', async () => {
        const message = chatBotInput.value.trim();
        if (message) {
            chatBotResponseDiv.innerHTML = 'Thinking...';
            try {
                const response = await fetch('/chatbot', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ message: message })
                });
                const data = await response.json();
                chatBotResponseDiv.innerHTML = data.reply;
                chatBotInput.value = '';
            } catch (error) {
                console.error('Error with chatbot:', error);
                chatBotResponseDiv.innerHTML = 'Error communicating with chatbot.';
            }
        }
    });

    // Handle text translation
    translateButton.addEventListener('click', async () => {
        const text = translateInput.value.trim();
        const targetLang = translateTargetLang.value;

        if (text && targetLang) {
            try {
                const response = await fetch('/gemini-translate', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ text, targetLang })
                });
                const data = await response.json();
                translatedOutput.value = data.translated;
            } catch (error) {
                console.error('Translation error:', error);
                translatedOutput.value = 'Error translating text.';
            }
        }
    });

    // --- Socket.IO Event Listeners ---

    // Listen for historical messages
    socket.on('message history', (messages) => {
        messagesDiv.innerHTML = ''; // Clear current messages first
        messages.forEach(msg => {
            displayMessage(msg.user, msg.text, msg.time);
        });
    });

    // Listen for new chat messages
    socket.on('chat message', async (msg) => {
        // If the message's original language is not the user's selected language, translate it
        if (msg.originalLang !== languageSelect.value && languageSelect.value !== 'en') { // Always show English if target is English
            try {
                const response = await fetch('/translate-message', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ text: msg.text, targetLang: languageSelect.value })
                });
                const data = await response.json();
                displayMessage(msg.user, data.translated, msg.time);
            } catch (error) {
                console.error('Error translating received message:', error);
                displayMessage(msg.user, msg.text + ' (Translation failed)', msg.time); // Fallback
            }
        } else {
            displayMessage(msg.user, msg.text, msg.time);
        }
    });

    // Listen for private messages
    socket.on('private message', (msg) => {
        displayMessage(`(Private) ${msg.from}`, msg.text, msg.time, true);
    });

    // Listen for private message status (from server)
    socket.on('private message status', (status) => {
        if (!status.success) {
            alert(status.message);
        }
    });

    // Listen for user list updates
    socket.on('user list', (users) => {
        userListDiv.innerHTML = ''; // Clear current list
        users.forEach(user => {
            const item = document.createElement('div');
            item.textContent = user;
            userListDiv.appendChild(item);
        });
    });

    // Listen for room list updates
    socket.on('room list', (rooms) => {
        roomListDiv.innerHTML = ''; // Clear current list
        rooms.forEach(room => {
            const item = document.createElement('div');
            item.textContent = room;
            item.classList.add('room-item');
            item.addEventListener('click', () => {
                // Autopopulate room name input and clear password for new join
                roomNameInput.value = room;
                roomPasswordInput.value = '';
                // You might want to automatically trigger join if not private, or prompt for password
            });
            roomListDiv.appendChild(item);
        });
    });

    // Listen for join errors (e.g., incorrect password)
    socket.on('join error', (message) => {
        alert(message);
        // On join error, you might want to re-emit the old room's history
        // or ensure the client's `currentRoom` state is correct.
        // For simplicity, this example just alerts.
    });
});