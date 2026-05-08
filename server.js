const express = require('express');
const https = require('https');
const fs = require('fs');
const socketIo = require('socket.io');
const webpush = require('web-push');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');

const options = {
  key: fs.readFileSync(__dirname + '/localhost-key.pem'),
  cert: fs.readFileSync(__dirname + '/localhost.pem')
};

const vapidKeys = {
    publicKey: 'BMGoao2Iy3hB9JWGT12dvFbKlpWdgBgcEytiHwXjTIV8Op3pMeNDptNdOFzn5ooewimCqTKZmXpDVx1JZG2RNBc',
    privateKey: 'GuEHFa-1H6NuamU1PzoLqb4ZyFWsCYNsjhfSkZh8IXg'
};

webpush.setVapidDetails('mailto:your@example.com', vapidKeys.publicKey, vapidKeys.privateKey);

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, './')));

const server = https.createServer(options, app);
const io = socketIo(server, { cors: { origin: "*", methods: ["GET", "POST"] } });

let subscriptions = [];
const reminders = new Map();

io.on('connection', (socket) => {
    console.log('Клиент подключён:', socket.id);
    socket.on('newTask', (task) => {
        io.emit('taskAdded', task);
        const payload = JSON.stringify({ title: 'Новая задача', body: task.text });
        subscriptions.forEach(sub => webpush.sendNotification(sub, payload).catch(err => console.error('Push error:', err)));
    });
    socket.on('newReminder', (reminder) => {
        const { id, text, reminderTime } = reminder;
        const delay = reminderTime - Date.now();
        if (delay <= 0) return;
        const timeoutId = setTimeout(() => {
            const payload = JSON.stringify({ title: 'Напоминание', body: text, reminderId: id });
            subscriptions.forEach(sub => webpush.sendNotification(sub, payload).catch(err => console.error('Push error:', err)));
            reminders.delete(id);
        }, delay);
        reminders.set(id, { timeoutId, text, reminderTime });
    });
    socket.on('disconnect', () => console.log('Клиент отключён:', socket.id));
});

app.post('/subscribe', (req, res) => { subscriptions.push(req.body); res.status(201).json({message:'OK'}); });
app.post('/unsubscribe', (req, res) => { subscriptions = subscriptions.filter(s => s.endpoint !== req.body.endpoint); res.status(200).json({message:'OK'}); });
app.post('/snooze', (req, res) => {
    const reminderId = parseInt(req.query.reminderId,10);
    if (!reminderId || !reminders.has(reminderId)) return res.status(404).json({error:'Not found'});
    const reminder = reminders.get(reminderId);
    clearTimeout(reminder.timeoutId);
    const newDelay = 5*60*1000;
    const newTimeoutId = setTimeout(() => {
        const payload = JSON.stringify({ title: 'Напоминание отложено', body: reminder.text, reminderId });
        subscriptions.forEach(sub => webpush.sendNotification(sub, payload).catch(err => console.error('Push error:', err)));
        reminders.delete(reminderId);
    }, newDelay);
    reminders.set(reminderId, { timeoutId: newTimeoutId, text: reminder.text, reminderTime: Date.now() + newDelay });
    res.status(200).json({message:'Snoozed'});
});

const PORT = 3001;
server.listen(PORT, () => console.log(`Сервер запущен на https://localhost:${PORT}`));
