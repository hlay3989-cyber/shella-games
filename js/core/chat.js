import { initFirebase } from '../firebase-config.js';
import { getProfile } from './session.js';
import { showToast } from './ui.js';
import { Sound } from './sound.js';

let chatUnsub = null;
let currentRoomCode = null;

export function initChat(roomCode) {
  currentRoomCode = roomCode;
  const profile = getProfile();
  
  // إنشاء زرار الدردشة لو مش موجود
  let chatBtn = document.getElementById('chat-fab');
  if (!chatBtn) {
    chatBtn = document.createElement('button');
    chatBtn.id = 'chat-fab';
    chatBtn.className = 'chat-fab';
    chatBtn.innerHTML = '💬 <span id="chat-badge" class="chat-badge" style="display:none">0</span>';
    document.body.appendChild(chatBtn);

    const chatWindow = document.createElement('div');
    chatWindow.id = 'chat-window';
    chatWindow.className = 'chat-window hidden';
    chatWindow.innerHTML = `
      <div class="chat-header">
        <h3>دردشة الغرفة</h3>
        <button id="chat-close" class="icon-btn" style="width:30px;height:30px;">✖</button>
      </div>
      <div id="chat-messages" class="chat-messages"></div>
      <div class="chat-input-area">
        <input type="text" id="chat-input" placeholder="اكتب رسالة..." maxlength="100" autocomplete="off">
        <button id="chat-send" class="btn btn-primary" style="min-height:40px; padding:8px 16px;">إرسال</button>
      </div>
    `;
    document.body.appendChild(chatWindow);

    chatBtn.addEventListener('click', () => {
      chatWindow.classList.remove('hidden');
      document.getElementById('chat-badge').style.display = 'none';
      scrollToBottom();
    });
    document.getElementById('chat-close').addEventListener('click', () => {
      chatWindow.classList.add('hidden');
    });

    const sendMsg = async () => {
      const input = document.getElementById('chat-input');
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      Sound.click();

      const { rtdb } = await initFirebase();
      const { ref, push } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
      
      await push(ref(rtdb, `rooms/${roomCode}/chat`), {
        uid: profile.uid,
        name: profile.name,
        text: text,
        avatarId: profile.avatarId,
        color: profile.color,
        photo: profile.photo || null,
        timestamp: Date.now()
      });
    };

    document.getElementById('chat-send').addEventListener('click', sendMsg);
    document.getElementById('chat-input').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') sendMsg();
    });
  }

  // الاستماع للرسائل الجديدة
  startChatListener(roomCode);
}

async function startChatListener(roomCode) {
  if (chatUnsub) chatUnsub();
  
  const { rtdb } = await initFirebase();
  const { ref, onValue, query, limitToLast } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');
  
  // بنجيب آخر 50 رسالة بس
  const chatRef = query(ref(rtdb, `rooms/${roomCode}/chat`), limitToLast(50));
  
  chatUnsub = onValue(chatRef, (snap) => {
    const data = snap.val() || {};
    const messages = Object.values(data).sort((a,b) => a.timestamp - b.timestamp);
    
    const container = document.getElementById('chat-messages');
    if (!container) return;

    container.innerHTML = messages.map(m => `
      <div class="chat-msg">
        <div class="chat-msg-name" style="color: ${m.color || 'var(--primary)'}">${escapeHtml(m.name)}</div>
        <div class="chat-msg-text">${escapeHtml(m.text)}</div>
      </div>
    `).join('');

    // عداد الرسائل الجديدة
    const win = document.getElementById('chat-window');
    if (win && win.classList.contains('hidden') && messages.length > 0) {
      const badge = document.getElementById('chat-badge');
      if (badge) {
        badge.style.display = 'inline-block';
        badge.textContent = parseInt(badge.textContent || 0) + 1;
      }
    }
    
    scrollToBottom();
  });
}

function scrollToBottom() {
  const container = document.getElementById('chat-messages');
  if (container) container.scrollTop = container.scrollHeight;
}

export function cleanupChat() {
  if (chatUnsub) { chatUnsub(); chatUnsub = null; }
  const chatBtn = document.getElementById('chat-fab');
  const chatWin = document.getElementById('chat-window');
  if (chatBtn) chatBtn.remove();
  if (chatWin) chatWin.remove();
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
      }
