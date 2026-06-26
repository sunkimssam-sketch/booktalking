// State Management
let books = [];
let currentBookId = "";
let currentBook = null;

// Quiz State
let currentQuizIndex = 0;
let selectedOptionIndex = null;
let correctAnswersCount = 0;
let quizCompleted = false;

// Chat State
let chatHistories = {}; // { bookId_charId: [ {sender, text, time} ] }
let activeChar = null;

// Mentor State
let currentFeedbackData = null;

// API Config
let geminiApiKey = "";

// Initialize App
document.addEventListener("DOMContentLoaded", () => {
  loadBooksData();
  setupTheme();
  setupTabs();
  setupEventListeners();
  setupTeacherModal();
  
  // Load initial book
  if (books.length > 0) {
    selectBook(books[0].id);
  }
});

// Load books from static JS data + localStorage
function loadBooksData() {
  const localBooks = localStorage.getItem("custom_books");
  if (localBooks) {
    try {
      const parsed = JSON.parse(localBooks);
      books = [...booksData, ...parsed];
    } catch (e) {
      console.error("Failed to parse custom books", e);
      books = [...booksData];
    }
  } else {
    books = [...booksData];
  }
  
  // Populating Book Selector
  const selector = document.getElementById("global-book-select");
  selector.innerHTML = "";
  books.forEach(book => {
    const opt = document.createElement("option");
    opt.value = book.id;
    opt.textContent = `${book.title} (${book.author})`;
    selector.appendChild(opt);
  });
  
  // Load API key from storage
  const savedKey = localStorage.getItem("gemini_api_key");
  if (savedKey) {
    geminiApiKey = savedKey;
    document.getElementById("teacher-api-key").value = savedKey;
    updateApiStatus(true);
  }
}

// Setup Light/Dark Theme
function setupTheme() {
  const themeToggle = document.getElementById("theme-toggle-btn");
  
  // Load theme preference
  const savedTheme = localStorage.getItem("theme") || "light";
  document.documentElement.setAttribute("data-theme", savedTheme);
  themeToggle.textContent = savedTheme === "light" ? "🌙" : "☀️";
  
  themeToggle.addEventListener("click", () => {
    const currentTheme = document.documentElement.getAttribute("data-theme");
    const newTheme = currentTheme === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", newTheme);
    localStorage.setItem("theme", newTheme);
    themeToggle.textContent = newTheme === "light" ? "🌙" : "☀️";
  });
}

// Tab Navigation
function setupTabs() {
  const tabButtons = document.querySelectorAll(".tab-btn");
  const tabPanels = document.querySelectorAll(".tab-panel");
  
  tabButtons.forEach(btn => {
    btn.addEventListener("click", () => {
      const targetTab = btn.getAttribute("data-tab");
      
      // Toggle active states
      tabButtons.forEach(b => b.classList.remove("active"));
      tabPanels.forEach(p => p.classList.remove("active"));
      
      btn.classList.add("active");
      document.getElementById(targetTab).classList.add("active");
      
      // Special tab load initializations
      if (targetTab === "tab-chat") {
        initChatTab();
      } else if (targetTab === "tab-mentor") {
        initMentorTab();
      } else if (targetTab === "tab-quiz") {
        initQuizTab();
      }
    });
  });
}

// Global Event Listeners
function setupEventListeners() {
  // Global Book Selector Change
  const selector = document.getElementById("global-book-select");
  selector.addEventListener("change", (e) => {
    selectBook(e.target.value);
  });
  
  // Quiz submit button
  document.getElementById("quiz-submit-btn").addEventListener("click", handleQuizSubmit);
  
  // Chat message submit
  document.getElementById("chat-input-form").addEventListener("submit", handleChatSend);
  
  // Mentor Feedback button
  document.getElementById("essay-feedback-btn").addEventListener("click", handleEssayFeedback);
  
  // Mentor Sub-tab Modes (Rubrics vs Diff)
  const modeButtons = document.querySelectorAll(".feedback-modes .mode-btn");
  modeButtons.forEach(btn => {
    btn.addEventListener("click", () => {
      modeButtons.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      
      const selectedMode = btn.getAttribute("data-mode");
      toggleFeedbackView(selectedMode);
    });
  });
  
  // Student Input count text characters
  const essayInput = document.getElementById("essay-student-input");
  essayInput.addEventListener("input", (e) => {
    const text = e.target.value;
    document.getElementById("essay-word-count").textContent = `글자 수: ${text.length}자`;
  });
}

// Select a book globally
function selectBook(bookId) {
  currentBookId = bookId;
  currentBook = books.find(b => b.id === bookId);
  
  // Sync select input if changed programmatically
  document.getElementById("global-book-select").value = bookId;
  
  // Reset tabs
  initQuizTab();
  
  // Clear chat active states and mentor previous responses
  activeChar = null;
  currentFeedbackData = null;
  resetMentorDisplay();
  
  // If active tab is chat or mentor, reload them
  const activeTabBtn = document.querySelector(".tab-btn.active");
  if (activeTabBtn) {
    const tabId = activeTabBtn.getAttribute("data-tab");
    if (tabId === "tab-chat") {
      initChatTab();
    } else if (tabId === "tab-mentor") {
      initMentorTab();
    }
  }
}

/* =========================================================================
   TAB 1: QUIZ ADVENTURE LOGIC
   ========================================================================= */
function initQuizTab() {
  currentQuizIndex = 0;
  selectedOptionIndex = null;
  correctAnswersCount = 0;
  quizCompleted = false;
  
  const submitBtn = document.getElementById("quiz-submit-btn");
  submitBtn.textContent = "정답 확인하기 ✔️";
  submitBtn.disabled = true;
  
  document.getElementById("quiz-feedback-msg").textContent = "";
  
  // Reset Verifier Panel
  const verifierPanel = document.getElementById("quiz-verifier-panel");
  verifierPanel.classList.remove("active");
  document.getElementById("verifier-chapter").textContent = "-";
  document.getElementById("verifier-text").textContent = "퀴즈 정답을 제출하면 이곳에 정확한 본문 출처 근거가 나타납니다.";
  
  renderQuizQuestion();
}

function renderQuizQuestion() {
  if (!currentBook) return;
  
  const quizzes = currentBook.quizzes;
  if (!quizzes || quizzes.length === 0) {
    document.getElementById("quiz-question-number").textContent = "퀴즈 준비 중";
    document.getElementById("quiz-question-text").textContent = "이 책에는 등록된 퀴즈가 없습니다. 선생님 모드에서 퀴즈를 생성해 주세요!";
    document.getElementById("quiz-options-container").innerHTML = "";
    document.getElementById("quiz-progress-indicator").style.width = "0%";
    return;
  }
  
  // Update Header progress
  document.getElementById("quiz-question-number").textContent = `Question ${currentQuizIndex + 1} of ${quizzes.length}`;
  const progressPercent = ((currentQuizIndex) / quizzes.length) * 100;
  document.getElementById("quiz-progress-indicator").style.width = `${progressPercent}%`;
  
  const quiz = quizzes[currentQuizIndex];
  document.getElementById("quiz-question-text").textContent = quiz.question;
  
  // Render options
  const optionsBox = document.getElementById("quiz-options-container");
  optionsBox.innerHTML = "";
  selectedOptionIndex = null;
  
  quiz.options.forEach((opt, idx) => {
    const btn = document.createElement("button");
    btn.className = "quiz-option-btn";
    btn.innerHTML = `<span class="quiz-option-num">${idx + 1}</span> ${opt}`;
    btn.addEventListener("click", () => selectQuizOption(idx));
    optionsBox.appendChild(btn);
  });
}

function selectQuizOption(optionIndex) {
  if (selectedOptionIndex !== null && document.getElementById("quiz-submit-btn").textContent !== "정답 확인하기 ✔️") {
    // Answer already submitted, options are locked
    return;
  }
  
  selectedOptionIndex = optionIndex;
  
  const optionButtons = document.querySelectorAll(".quiz-option-btn");
  optionButtons.forEach((btn, idx) => {
    if (idx === optionIndex) {
      btn.classList.add("selected");
    } else {
      btn.classList.remove("selected");
    }
  });
  
  document.getElementById("quiz-submit-btn").disabled = false;
}

function handleQuizSubmit() {
  const submitBtn = document.getElementById("quiz-submit-btn");
  const quizzes = currentBook.quizzes;
  const quiz = quizzes[currentQuizIndex];
  
  if (submitBtn.textContent.includes("다음 퀴즈로") || submitBtn.textContent.includes("결과 확인하기")) {
    // Go to next question or complete
    currentQuizIndex++;
    if (currentQuizIndex < quizzes.length) {
      selectedOptionIndex = null;
      submitBtn.textContent = "정답 확인하기 ✔️";
      submitBtn.disabled = true;
      document.getElementById("quiz-feedback-msg").textContent = "";
      
      // Reset Verifier
      const verifierPanel = document.getElementById("quiz-verifier-panel");
      verifierPanel.classList.remove("active");
      document.getElementById("verifier-chapter").textContent = "-";
      document.getElementById("verifier-text").textContent = "퀴즈 정답을 제출하면 이곳에 정확한 본문 출처 근거가 나타납니다.";
      
      renderQuizQuestion();
    } else {
      showQuizResults();
    }
    return;
  }
  
  // Evaluate Answer
  const optionButtons = document.querySelectorAll(".quiz-option-btn");
  const feedbackMsg = document.getElementById("quiz-feedback-msg");
  const isCorrect = selectedOptionIndex === quiz.correctIndex;
  
  optionButtons.forEach((btn, idx) => {
    btn.classList.remove("selected");
    if (idx === quiz.correctIndex) {
      btn.classList.add("correct");
    } else if (idx === selectedOptionIndex) {
      btn.classList.add("incorrect");
    }
  });
  
  if (isCorrect) {
    correctAnswersCount++;
    feedbackMsg.innerHTML = "<span style='color: var(--success-color);'>🎉 정답입니다! 아주 잘 읽었어요.</span>";
  } else {
    feedbackMsg.innerHTML = "<span style='color: var(--danger-color);'>😢 아쉽지만 틀렸어요. 아래 정답 근거를 읽어보세요!</span>";
  }
  
  // Show Verifier Panel & Source context
  const verifierPanel = document.getElementById("quiz-verifier-panel");
  verifierPanel.classList.add("active");
  
  document.getElementById("verifier-chapter").textContent = quiz.sourceChapter;
  document.getElementById("verifier-text").textContent = quiz.sourceContext;
  
  // Transition Submit Button
  if (currentQuizIndex + 1 < quizzes.length) {
    submitBtn.textContent = "다음 퀴즈로 ➡️";
  } else {
    submitBtn.textContent = "결과 확인하기 📊";
  }
}

function showQuizResults() {
  const quizzes = currentBook.quizzes;
  const optionsBox = document.getElementById("quiz-options-container");
  
  document.getElementById("quiz-question-number").textContent = "퀴즈 완료!";
  document.getElementById("quiz-progress-indicator").style.width = "100%";
  
  const scorePercent = Math.round((correctAnswersCount / quizzes.length) * 100);
  
  document.getElementById("quiz-question-text").textContent = "독서 퀴즈 모험 결과!";
  
  optionsBox.innerHTML = `
    <div class="quiz-result-card">
      <div class="result-circle ${scorePercent === 100 ? 'perfect' : ''}">
        <span class="result-score">${correctAnswersCount} / ${quizzes.length}</span>
        <span class="result-total">맞힌 개수</span>
      </div>
      <div>
        <h4 style="font-size: 18px; font-weight: 700; margin-bottom: 8px;">
          ${scorePercent === 100 ? '🥇 완벽해요! 책 마스터!' : scorePercent >= 70 ? '🥈 훌륭해요! 책 내용을 깊이 파악했네요.' : '🥉 고지가 머지않았어요. 본문을 한 번 더 읽어보세요!'}
        </h4>
        <p style="font-size: 13px; color: var(--text-secondary);">
          획득한 이해도 점수: <strong>${scorePercent}점</strong>
        </p>
      </div>
    </div>
  `;
  
  const submitBtn = document.getElementById("quiz-submit-btn");
  submitBtn.textContent = "다시 도전하기 🔄";
  submitBtn.disabled = false;
  submitBtn.addEventListener("click", () => {
    initQuizTab();
  }, { once: true });
}

/* =========================================================================
   TAB 2: TALK TO CHARACTER LOGIC
   ========================================================================= */
function initChatTab() {
  const charList = document.getElementById("chat-char-list");
  charList.innerHTML = "";
  
  if (!currentBook || !currentBook.characters || currentBook.characters.length === 0) {
    document.getElementById("active-char-name").textContent = "캐릭터 준비 중";
    document.getElementById("active-char-avatar").textContent = "❓";
    document.getElementById("active-char-desc").textContent = "이 책에는 등록된 캐릭터가 없습니다.";
    document.getElementById("chat-messages-box").innerHTML = "";
    document.getElementById("chat-suggestions-box").innerHTML = "";
    return;
  }
  
  // Render character sidebar list
  currentBook.characters.forEach((char, idx) => {
    const card = document.createElement("div");
    card.className = `char-card ${activeChar?.id === char.id || (!activeChar && idx === 0) ? 'active' : ''}`;
    card.innerHTML = `
      <div class="char-avatar">${char.avatar}</div>
      <div class="char-info">
        <div class="char-name">${char.name}</div>
        <div class="char-desc">${char.tags ? char.tags.join(" • ") : '캐릭터'}</div>
      </div>
    `;
    
    card.addEventListener("click", () => {
      document.querySelectorAll(".char-card").forEach(c => c.classList.remove("active"));
      card.classList.add("active");
      selectCharacter(char);
    });
    
    charList.appendChild(card);
  });
  
  // Select first character if none selected
  if (!activeChar) {
    selectCharacter(currentBook.characters[0]);
  } else {
    // If book changed, activeChar might belong to old book, sync it
    const synced = currentBook.characters.find(c => c.id === activeChar.id);
    selectCharacter(synced || currentBook.characters[0]);
  }
}

function selectCharacter(character) {
  activeChar = character;
  
  // Update header
  document.getElementById("active-char-name").textContent = character.name;
  document.getElementById("active-char-avatar").textContent = character.avatar;
  document.getElementById("active-char-desc").textContent = `${currentBook.title}의 믿음직한 주인공`;
  
  // Load chat history
  const chatKey = `${currentBookId}_${character.id}`;
  if (!chatHistories[chatKey]) {
    // Setup initial greeting message
    chatHistories[chatKey] = [
      {
        sender: "bot",
        text: character.greeting,
        time: getCurrentTimeString()
      }
    ];
  }
  
  renderChatMessages();
  renderChatSuggestions();
}

function renderChatMessages() {
  const chatKey = `${currentBookId}_${activeChar.id}`;
  const messages = chatHistories[chatKey] || [];
  const msgBox = document.getElementById("chat-messages-box");
  msgBox.innerHTML = "";
  
  messages.forEach(msg => {
    const bubble = document.createElement("div");
    bubble.className = `msg-bubble ${msg.sender}`;
    bubble.innerHTML = `
      <div class="msg-content">${msg.text}</div>
      <div class="msg-time">${msg.time}</div>
    `;
    msgBox.appendChild(bubble);
  });
  
  // Scroll to bottom
  msgBox.scrollTop = msgBox.scrollHeight;
}

function renderChatSuggestions() {
  const suggestBox = document.getElementById("chat-suggestions-box");
  suggestBox.innerHTML = "";
  
  if (!activeChar.suggestedQuestions) return;
  
  activeChar.suggestedQuestions.forEach(q => {
    const chip = document.createElement("button");
    chip.className = "chip-btn";
    chip.textContent = q;
    chip.addEventListener("click", () => {
      document.getElementById("chat-message-input").value = q;
      handleChatSend(null);
    });
    suggestBox.appendChild(chip);
  });
}

function handleChatSend(e) {
  if (e) e.preventDefault();
  
  const inputEl = document.getElementById("chat-message-input");
  const text = inputEl.value.trim();
  if (!text) return;
  
  // Clear input
  inputEl.value = "";
  
  const chatKey = `${currentBookId}_${activeChar.id}`;
  
  // Push user message
  const userMsg = {
    sender: "user",
    text: text,
    time: getCurrentTimeString()
  };
  chatHistories[chatKey].push(userMsg);
  renderChatMessages();
  
  // Render typing indicator
  showTypingIndicator();
  
  // Trigger AI / Simulated response
  if (geminiApiKey) {
    getLiveChatResponse(text);
  } else {
    setTimeout(() => {
      getSimulatedChatResponse(text);
    }, 1000);
  }
}

function showTypingIndicator() {
  const msgBox = document.getElementById("chat-messages-box");
  
  const indicator = document.createElement("div");
  indicator.className = "msg-bubble bot typing-indicator-wrapper";
  indicator.innerHTML = `
    <div class="typing-indicator">
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
    </div>
  `;
  msgBox.appendChild(indicator);
  msgBox.scrollTop = msgBox.scrollHeight;
}

function removeTypingIndicator() {
  const indicators = document.querySelectorAll(".typing-indicator-wrapper");
  indicators.forEach(i => i.remove());
}

// Heuristic keyword matcher for offline safe character conversation
function getSimulatedChatResponse(userText) {
  removeTypingIndicator();
  const chatKey = `${currentBookId}_${activeChar.id}`;
  const dialog = activeChar.offlineDialog || { "기본": "재미있는 질문이네! 같이 책에 대해 더 깊이 대화해 보자." };
  
  let responseText = dialog["기본"];
  
  // Find keyword matches
  const keys = Object.keys(dialog);
  for (const k of keys) {
    if (k !== "기본" && userText.includes(k)) {
      responseText = dialog[k];
      break;
    }
  }
  
  const botMsg = {
    sender: "bot",
    text: responseText,
    time: getCurrentTimeString()
  };
  
  chatHistories[chatKey].push(botMsg);
  renderChatMessages();
}

// Call live Gemini model for conversational roleplay
async function getLiveChatResponse(userText) {
  const chatKey = `${currentBookId}_${activeChar.id}`;
  
  // Gather last 4 messages for conversational history
  const recentHistory = chatHistories[chatKey].slice(-5);
  const formattedHistory = recentHistory.map(m => `${m.sender === 'user' ? '학생' : activeChar.name}: ${m.text}`).join("\n");
  
  const characterTraits = activeChar.tags ? activeChar.tags.join(", ") : "친근하고 정직한 주인공";
  
  const prompt = `당신은 도서 "${currentBook.title}"에 등장하는 주인공 캐릭터 "${activeChar.name}"입니다. 
다음 성격 특성을 반영하여 초등학교 5학년 학생과 대화해 주세요: "${characterTraits}".

반드시 지켜야 할 페르소나 규칙:
1. 5학년 초등학생 눈높이에 맞게 쉽고 흥미로운 한국어(어린 왕자처럼 귀여운 말투, 혹은 사막여우처럼 지혜롭고 차분한 말투)로 친절히 답변하십시오.
2. 절대로 안전하지 않은 화제(비속어, 정치, 폭력 등)에 동참하지 말고, 그런 질문이 오면 부드럽고 긍정적으로 독서 교육에 집중할 수 있도록 유도해 주세요.
3. 책의 역사나 사실적 세계관을 벗어나지 마세요.
4. 답변은 스마트보드나 모바일 스크린에 잘 읽히도록 최대 2-3문장 이내로 끊어서 간결하게 핵심만 보내세요.

최근 대화 기록:
${formattedHistory}
학생의 새 메시지: "${userText}"
${activeChar.name}의 답변:`;

  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiApiKey}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      })
    });
    
    const data = await res.json();
    removeTypingIndicator();
    
    let answer = "";
    if (data.candidates && data.candidates[0].content.parts[0].text) {
      answer = data.candidates[0].content.parts[0].text.trim();
    } else {
      answer = "어라라? 머릿속이 살짝 어지러워져서 방금 말을 못 들었어. 다시 다정하게 얘기해 줘!";
    }
    
    const botMsg = {
      sender: "bot",
      text: answer,
      time: getCurrentTimeString()
    };
    
    chatHistories[chatKey].push(botMsg);
    renderChatMessages();
    
  } catch (error) {
    console.error("Gemini API Error", error);
    removeTypingIndicator();
    getSimulatedChatResponse(userText); // Fallback to offline
  }
}

/* =========================================================================
   TAB 3: BOOK REPORT MENTOR (DUAL PANEL) LOGIC
   ========================================================================= */
function initMentorTab() {
  const presetBox = document.getElementById("essay-presets-box");
  presetBox.innerHTML = "";
  
  if (!currentBook || !currentBook.essayTemplates || currentBook.essayTemplates.length === 0) {
    presetBox.innerHTML = "<span style='font-size:12px; color:var(--text-light);'>연습용 초안이 없습니다.</span>";
    return;
  }
  
  // Render presets
  currentBook.essayTemplates.forEach((temp, idx) => {
    const btn = document.createElement("button");
    btn.className = "btn-preset";
    btn.textContent = temp.title.split("(")[0].trim(); // Display title snippet
    btn.title = temp.description;
    
    btn.addEventListener("click", () => {
      const textarea = document.getElementById("essay-student-input");
      textarea.value = temp.text;
      document.getElementById("essay-word-count").textContent = `글자 수: ${temp.text.length}자`;
      resetMentorDisplay();
    });
    
    presetBox.appendChild(btn);
  });
}

function resetMentorDisplay() {
  document.getElementById("feedback-empty-state").style.display = "flex";
  document.getElementById("rubrics-grid-view").style.display = "none";
  document.getElementById("comparison-diff-view").style.display = "none";
  
  // Reset modes
  document.querySelectorAll(".feedback-modes .mode-btn").forEach(b => b.classList.remove("active"));
  document.querySelector(".feedback-modes .mode-btn[data-mode='mode-rubrics']").classList.add("active");
}

function handleEssayFeedback() {
  const studentText = document.getElementById("essay-student-input").value.trim();
  
  if (!studentText) {
    alert("감상문을 먼저 적어주세요!");
    return;
  }
  
  // Loading state
  const feedbackBtn = document.getElementById("essay-feedback-btn");
  feedbackBtn.disabled = true;
  feedbackBtn.innerHTML = "⚡ 분석 중 (Grader Analysis)...";
  
  // Clear displays to show loading
  document.getElementById("feedback-empty-state").style.display = "none";
  document.getElementById("rubrics-grid-view").style.display = "none";
  document.getElementById("comparison-diff-view").style.display = "none";
  
  const loader = document.createElement("div");
  loader.id = "feedback-loader";
  loader.className = "feedback-empty";
  loader.innerHTML = `
    <span class="feedback-empty-icon" style="animation: pulse 1s infinite;">🪄</span>
    <div>
      <h4 style="font-weight: 700;">올바른 5학년 맞춤형 4대 기준 첨삭을 수립 중입니다</h4>
      <p style="font-size: 12px; color: var(--text-secondary); margin-top: 4px;">문단 구조, 완결성, 문장 다듬기, 맞춤법을 면밀히 분석하고 있습니다...</p>
    </div>
  `;
  document.getElementById("feedback-content-area").appendChild(loader);

  // Check if input matches preset draft for instant perfect verification loading
  const presetMatch = currentBook && currentBook.essayTemplates && 
                      currentBook.essayTemplates.find(t => t.text.replace(/\s+/g, '') === studentText.replace(/\s+/g, ''));
                      
  if (presetMatch) {
    setTimeout(() => {
      loader.remove();
      currentFeedbackData = presetMatch.expectedFeedback;
      renderFeedbackResults();
      feedbackBtn.disabled = false;
      feedbackBtn.innerHTML = "✨ AI 첨삭 받기";
    }, 1200);
    return;
  }
  
  // If API key is available, run live Gemini
  if (geminiApiKey) {
    runLiveEssayFeedback(studentText, feedbackBtn, loader);
  } else {
    // If not matching preset and offline, run client-side heuristic parser
    setTimeout(() => {
      loader.remove();
      currentFeedbackData = runHeuristicEssayFeedback(studentText);
      renderFeedbackResults();
      feedbackBtn.disabled = false;
      feedbackBtn.innerHTML = "✨ AI 첨삭 받기";
    }, 1500);
  }
}

// Client-side rule-based regex spelling checker & stylistic evaluator
function runHeuristicEssayFeedback(text) {
  const charCount = text.length;
  
  // 1. Paragraph breaks count
  const paragraphs = text.split(/\n+/).filter(p => p.trim().length > 0);
  const paragraphCount = paragraphs.length;
  
  let paragraphScore = "3/3";
  let paragraphEval = "서론, 본론, 결론의 문단 나누기가 잘 구성되어 있어 전달하고자 하는 주장이 명확하게 정돈되어 있습니다.";
  let paragraphDetails = [];
  
  if (paragraphCount === 1) {
    paragraphScore = "1/3";
    paragraphEval = "감상문 전체가 하나의 큰 문단(덩어리)으로 작성되어 가독성이 부족합니다. 중심 생각이나 사건 전개에 맞춰 서론-본론-결론의 3개 문단으로 쪼개는 훈련이 권장됩니다.";
    
    // Find midpoint indices to suggest break positions
    const midPoint = Math.floor(text.length / 2);
    const splitIndex = text.indexOf(" ", midPoint);
    if (splitIndex > 0) {
      paragraphDetails.push({
        type: "paragraph-break",
        offset: splitIndex,
        text: `[문단 분기 추천] 약 ${splitIndex}자 부근: 책의 사실적 요약에서 나만의 고유 느낌/생각으로 넘어가는 구간에서 엔터(Enter) 키를 눌러 새 문단을 시작해 보아요.`
      });
    }
  } else if (paragraphCount === 2) {
    paragraphScore = "2/3";
    paragraphEval = "문단이 두 개로 나뉘어 다소 정돈되었으나, 문장이 전개되는 흐름에 맞춰 3단 구성(서론, 본론, 결론)을 채택하는 것이 5학년 수준 글쓰기 규범에 더 적합합니다.";
  }
  
  // 2. Completeness (Lesson & personal evaluation)
  let completenessScore = "3/3";
  let completenessEval = "글의 첫인상부터 책의 중심 가치를 언급하였으며, 끝맺음에서 학생만의 성실한 다짐이 충분히 기술되었습니다.";
  let completenessDetails = [];
  
  if (charCount < 120) {
    completenessScore = "1.5/3";
    completenessEval = "작성된 감상문 전체 길이가 너무 짧습니다. 5학년 권장 기준인 250자 이상을 충족시키고 책의 주된 인물 갈등이나 거기서 느낀 자기 반성을 보충해야 합니다.";
    completenessDetails.push({
      type: "suggest-add",
      text: "해당 도서에서 가장 기억에 남는 장면 한 가지를 꼽고, 왜 그렇게 느꼈는지 한 줄 이상 묘사해 보십시오."
    });
  } else if (!text.includes("다짐") && !text.includes("하겠") && !text.includes("야겠다") && !text.includes("느꼈")) {
    completenessScore = "2/3";
    completenessEval = "책의 사건 줄거리는 잘 요약되었으나, 책을 덮은 뒤 학생 본인이 실천하고자 하는 주관적 느낀 점과 다짐이 모호합니다.";
    completenessDetails.push({
      type: "suggest-add",
      text: "결론부에 '이 책을 읽고 나는 앞으로 친구들 관계에서 어떤 배려를 실천할 것인가?'에 대한 다짐을 더해 주세요."
    });
  }
  
  // 3. Sentence refining (Remove off-topics & slangs)
  let refiningScore = "3/3";
  let refiningEval = "불필요한 중언부언이 거의 없고, 독서 목적에 어긋나지 않는 올바른 어휘 선택을 하였습니다.";
  let refiningDetails = [];
  
  // Check typical online slang
  const slangWords = [
    { word: "개노답", rep: "너무나 아쉬운 것", reason: "초등생 글쓰기에 어울리지 않는 격한 비속어" },
    { word: "노양심", rep: "양심이 없는 것", reason: "공식 글쓰기에 적절하지 않은 비표준 인터넷 합성어" },
    { word: "런했다", rep: "도망치고 말았다", reason: "영어 은어를 차용한 은어식 문장 구조" },
    { word: "개꿀", rep: "매우 다행스러운 일", reason: "구어적 은어 사용" },
    { word: "개노잼", rep: "재미가 없는 것", reason: "부적절한 비속어형 접사 사용" },
    { word: "개꿀잼", rep: "무척 흥미로운 것", reason: "구어적 비속어 사용" }
  ];
  
  let tempRefinedText = text;
  slangWords.forEach(sw => {
    if (text.includes(sw.word)) {
      refiningScore = "2/3";
      refiningEval = "초등학생 독서 글짓기 문맥에 어울리지 않는 부적합한 유행어나 줄임말, 비속한 언어 습관이 포함되어 있어 교정이 요구됩니다.";
      refiningDetails.push({
        type: "replace",
        text: sw.word,
        replacement: sw.rep,
        reason: sw.reason
      });
      tempRefinedText = tempRefinedText.replaceAll(sw.word, sw.rep);
    }
  });
  
  // 4. Spelling & Spacing
  let spellingScore = "3/3";
  let spellingEval = "맞춤법 규정을 훌륭히 준수하였으며 조사 띄어쓰기 실수가 발견되지 않았습니다.";
  let spellingDetails = [];
  
  // Simple check database
  const typos = [
    { bad: "어린왕자", good: "어린 왕자", r: "고유명사의 띄어쓰기 규정" },
    { bad: "자전거도둑", good: "자전거 도둑", r: "도서 명사의 띄어쓰기 규정" },
    { bad: "샬롯의거미줄", good: "샬롯의 거미줄", r: "도서 고유명사의 띄어쓰기 규정" },
    { bad: "안녕히계새요", good: "안녕히 계세요", r: "올바른 종결 모음 사용" },
    { bad: "예들 들어", good: "예를 들어", r: "올바른 조사 명사 결합" },
    { bad: "델꼬가서", good: "데리고 가서", r: "방언 및 구어 오용 표현" },
    { bad: "못할것이다", good: "못할 것이다", r: "의존명사 '것'의 띄어쓰기 의무" },
    { bad: "살아야하기때문이다", good: "살아야 하기 때문이다", r: "의존명사 '때문' 띄어쓰기" },
    { bad: "양보해줘야 겠다", good: "양보해줘야겠다", r: "보조형용사 어미 결합 시 띄어쓰기 방지" },
    { bad: "내꺼니까", good: "내 것이니까", r: "구어체 변형 단어 표준어 교정" },
    { bad: "편할것이긴 하다", good: "편할 것이긴 하다", r: "의존명사 띄어쓰기" },
    { bad: "생각해야 겠다", good: "생각해야겠다", r: "어미 '겠다'는 앞말에 밀착" },
    { bad: "안하고", good: "안 하고", r: "부사 '안'과 동사 띄어쓰기" },
    { bad: "않하고", good: "안 하고", r: "부정형 조사와 단어 띄어쓰기 교정" }
  ];
  
  let correctedOutput = tempRefinedText;
  
  typos.forEach(t => {
    if (correctedOutput.includes(t.bad)) {
      spellingScore = "2/3";
      spellingEval = "글을 받아쓰는 과정에서 일상어 띄어쓰기 규칙이나 어미 결합 실수가 있습니다. 교정 부분을 면밀히 확인하세요.";
      
      const occurrences = (correctedOutput.split(t.bad).length - 1);
      spellingDetails.push({
        original: t.bad,
        corrected: t.good,
        reason: t.r,
        count: occurrences
      });
      
      correctedOutput = correctedOutput.replaceAll(t.bad, t.good);
    }
  });
  
  // Format simulated output
  return {
    rubrics: {
      paragraphing: { score: paragraphScore, eval: paragraphEval, details: paragraphDetails },
      completeness: { score: completenessScore, eval: completenessEval, details: completenessDetails },
      refining: { score: refiningScore, eval: refiningEval, details: refiningDetails },
      spelling: { score: spellingScore, eval: spellingEval, details: spellingDetails }
    },
    correctedText: correctedOutput
  };
}

// Call live Gemini model for detailed essay rubric analyses
async function runLiveEssayFeedback(studentEssay, feedbackBtn, loader) {
  const prompt = `초등학교 5학년 학생이 작성한 독서감상문을 첨삭하고 평가해 주세요.
책 제목: "${currentBook.title}" (저자: ${currentBook.author})
학생이 쓴 감상문:
"""
${studentEssay}
"""

다음 4가지 기준(루브릭)에 따라 상세하고 친절하게 첨삭해 주세요. 어조는 초등학교 5학년 학생에게 따뜻한 격려를 건네는 인공지능 선생님 말투(존댓말)여야 합니다.

평가 기준:
① 문단 나누기 (Paragraphing): 줄바꿈 없이 하나의 문단으로 길게 썼는지 확인하고, 서론-본론-결론 흐름에 맞게 단락을 나눌 수 있는 지점 지정을 추천해 주세요. (점수: 3점 만점)
② 글의 완결성 (Completeness): 책이 주는 궁극적인 우정/양심 등의 교훈과 이에 관한 본인 생각 및 미래 다짐이 제대로 담겨 완결성을 띠는지 판단해 주세요. (점수: 3점 만점)
③ 문장 다듬기 (Refining): 문맥에 방해되는 불필요한 사족 문장은 [삭제]하도록 하고, 격렬한 신조어나 초등학생 글에 적합하지 않은 비속어/비표준 은어는 알맞은 품위 있는 단어로 [대체]를 지시해 주세요. (점수: 3점 만점)
④ 맞춤법 및 띄어쓰기 (Spelling): 철자 오류와 띄어쓰기 맞춤법(특히 책제목 띄어쓰기 포함) 오류를 지적하고 수정안을 주십시오. (점수: 3점 만점)

반드시 다른 군더더기 텍스트 없이 아래 형식의 완벽한 JSON 데이터로만 출력하십시오:
{
  "rubrics": {
    "paragraphing": {
      "score": "X/3",
      "eval": "평가 총평 요약문",
      "details": [
        { "type": "paragraph-break", "offset": 줄 바꿀 부근 글자 수 인덱스 숫자, "text": "추천 사유 설명" }
      ]
    },
    "completeness": {
      "score": "X/3",
      "eval": "평가 총평 요약문",
      "details": [
        { "type": "suggest-add", "text": "추가 추천 문장 가이드" }
      ]
    },
    "refining": {
      "score": "X/3",
      "eval": "평가 총평 요약문",
      "details": [
        { "type": "delete", "text": "삭제할 문장 전체", "reason": "불필요한 이유" },
        { "type": "replace", "text": "수정 대상 은어/어절", "replacement": "올바른 단어", "reason": "교정 사유" }
      ]
    },
    "spelling": {
      "score": "X/3",
      "eval": "평가 총평 요약문",
      "details": [
        { "original": "틀린 표기", "corrected": "바른 표기", "reason": "어긋난 규칙 설명", "count": 1 }
      ]
    }
  },
  "correctedText": "모든 맞춤법과 띄어쓰기, 슬랭 교정, 문단 정리가 완비된 최종 수정본 전체 감상문 텍스트"
}`;

  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiApiKey}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json"
        }
      })
    });
    
    const data = await res.json();
    loader.remove();
    feedbackBtn.disabled = false;
    feedbackBtn.innerHTML = "✨ AI 첨삭 받기";
    
    if (data.candidates && data.candidates[0].content.parts[0].text) {
      const rawText = data.candidates[0].content.parts[0].text.trim();
      currentFeedbackData = JSON.parse(rawText);
      renderFeedbackResults();
    } else {
      throw new Error("Empty AI Grader response");
    }
    
  } catch (error) {
    console.error("Gemini Grader Fetch/Parse Error", error);
    loader.remove();
    feedbackBtn.disabled = false;
    feedbackBtn.innerHTML = "✨ AI 첨삭 받기";
    
    // Fallback to client heuristic
    currentFeedbackData = runHeuristicEssayFeedback(studentEssay);
    renderFeedbackResults();
  }
}

function renderFeedbackResults() {
  if (!currentFeedbackData) return;
  
  // Render Rubrics view
  const rubricView = document.getElementById("rubrics-grid-view");
  rubricView.innerHTML = "";
  rubricView.style.display = "flex";
  
  const rub = currentFeedbackData.rubrics;
  
  // Render Rubric Card 1: Paragraphing
  const pCard = document.createElement("div");
  pCard.className = "rubric-card p-break";
  pCard.innerHTML = `
    <div class="rubric-header">
      <span class="rubric-title">① 문단 나누기 (Paragraphing) 🧱</span>
      <span class="rubric-score">${rub.paragraphing.score}</span>
    </div>
    <div class="rubric-eval">${rub.paragraphing.eval}</div>
  `;
  if (rub.paragraphing.details && rub.paragraphing.details.length > 0) {
    const list = document.createElement("ul");
    list.className = "rubric-details-list";
    rub.paragraphing.details.forEach(d => {
      list.innerHTML += `<li class="rubric-detail-item">💡 ${d.text}</li>`;
    });
    pCard.appendChild(list);
  }
  rubricView.appendChild(pCard);
  
  // Render Rubric Card 2: Completeness
  const cCard = document.createElement("div");
  cCard.className = "rubric-card complete";
  cCard.innerHTML = `
    <div class="rubric-header">
      <span class="rubric-title">② 글의 완결성 (Completeness) 🏆</span>
      <span class="rubric-score">${rub.completeness.score}</span>
    </div>
    <div class="rubric-eval">${rub.completeness.eval}</div>
  `;
  if (rub.completeness.details && rub.completeness.details.length > 0) {
    const list = document.createElement("ul");
    list.className = "rubric-details-list";
    rub.completeness.details.forEach(d => {
      list.innerHTML += `<li class="rubric-detail-item">✏️ ${d.text}</li>`;
    });
    cCard.appendChild(list);
  }
  rubricView.appendChild(cCard);
  
  // Render Rubric Card 3: Refining
  const rCard = document.createElement("div");
  rCard.className = "rubric-card refine";
  rCard.innerHTML = `
    <div class="rubric-header">
      <span class="rubric-title">③ 문장 다듬기 (Refining) ✂️</span>
      <span class="rubric-score">${rub.refining.score}</span>
    </div>
    <div class="rubric-eval">${rub.refining.eval}</div>
  `;
  if (rub.refining.details && rub.refining.details.length > 0) {
    const list = document.createElement("ul");
    list.className = "rubric-details-list";
    rub.refining.details.forEach(d => {
      if (d.type === "delete" || d.text && !d.replacement) {
        list.innerHTML += `<li class="rubric-detail-item" style="color: #c0392b;">⛔ 삭제 추천: "${d.text}" — <span style="font-size:11px; color:var(--text-secondary);">${d.reason}</span></li>`;
      } else {
        list.innerHTML += `<li class="rubric-detail-item">🔄 어휘 대체: "${d.text}" ➡️ "${d.replacement}" — <span style="font-size:11px; color:var(--text-secondary);">${d.reason}</span></li>`;
      }
    });
    rCard.appendChild(list);
  }
  rubricView.appendChild(rCard);
  
  // Render Rubric Card 4: Spelling
  const sCard = document.createElement("div");
  sCard.className = "rubric-card spelling";
  sCard.innerHTML = `
    <div class="rubric-header">
      <span class="rubric-title">④ 맞춤법 및 띄어쓰기 (Spelling) 📌</span>
      <span class="rubric-score">${rub.spelling.score}</span>
    </div>
    <div class="rubric-eval">${rub.spelling.eval}</div>
  `;
  if (rub.spelling.details && rub.spelling.details.length > 0) {
    const list = document.createElement("ul");
    list.className = "rubric-details-list";
    rub.spelling.details.forEach(d => {
      list.innerHTML += `<li class="rubric-detail-item">✅ "${d.original || d.bad}" ➡️ "${d.corrected || d.good}" (${d.reason})</li>`;
    });
    sCard.appendChild(list);
  }
  rubricView.appendChild(sCard);
  
  // Render Comparison Diff View
  renderComparisonDiff();
}

function renderComparisonDiff() {
  const diffBox = document.getElementById("comparison-diff-view");
  diffBox.innerHTML = "";
  
  const originalText = document.getElementById("essay-student-input").value;
  let markedUpHtml = originalText;
  
  // 1. Process deletions and replacements from Rubrics details
  const rub = currentFeedbackData.rubrics;
  
  // Handle Spelling highlights
  if (rub.spelling && rub.spelling.details) {
    rub.spelling.details.forEach(s => {
      const orig = s.original || s.bad;
      const corr = s.corrected || s.good;
      
      if (orig && corr && markedUpHtml.includes(orig)) {
        // Safe regex escaping
        const escaped = orig.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        const regex = new RegExp(escaped, 'g');
        markedUpHtml = markedUpHtml.replace(regex, `<del class="diff-del">${orig}</del><ins class="diff-ins">${corr}</ins>`);
      }
    });
  }
  
  // Handle Sentence replacements/deletes
  if (rub.refining && rub.refining.details) {
    rub.refining.details.forEach(r => {
      const orig = r.text;
      const rep = r.replacement;
      
      if (orig && markedUpHtml.includes(orig)) {
        const escaped = orig.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        const regex = new RegExp(escaped, 'g');
        
        if (rep) {
          markedUpHtml = markedUpHtml.replace(regex, `<del class="diff-del">${orig}</del><ins class="diff-ins">${rep}</ins>`);
        } else {
          // just delete
          markedUpHtml = markedUpHtml.replace(regex, `<del class="diff-del">${orig}</del>`);
        }
      }
    });
  }
  
  // Handle paragraph break markings
  if (rub.paragraphing && rub.paragraphing.details) {
    let offsetAdjustment = 0;
    
    // Sort details by offset ascending to process correctly
    const sortedBreaks = [...rub.paragraphing.details].sort((a,b) => a.offset - b.offset);
    
    sortedBreaks.forEach(b => {
      if (b.offset && b.offset > 0 && b.offset < markedUpHtml.length) {
        const breakTag = `<div class="paragraph-break-line">[¶ 추천: 여기서 줄바꿈하고 들여쓰기]</div>`;
        const insertPos = b.offset + offsetAdjustment;
        
        markedUpHtml = markedUpHtml.slice(0, insertPos) + breakTag + markedUpHtml.slice(insertPos);
        offsetAdjustment += breakTag.length;
      }
    });
  }
  
  // Renders the highlighted comparison text
  diffBox.innerHTML = `
    <div style="font-weight:700; font-size:12px; color:var(--text-secondary); margin-bottom:12px; border-bottom:1px solid var(--bg-tertiary); padding-bottom:6px;">
      🔴 첨삭 제안 비교 (<del class="diff-del">삭제/틀린단어</del> ➡️ <ins class="diff-ins">추가/올바른단어</ins>)
    </div>
    <div style="padding:4px; font-family:inherit;">${markedUpHtml}</div>
    <div style="margin-top:20px; font-weight:700; font-size:12px; color:var(--text-secondary); margin-bottom:12px; border-top:1px dashed var(--text-light); padding-top:12px;">
      🟢 최종 추천 정본 (Polished Output)
    </div>
    <div style="padding:14px; background:var(--bg-primary); border-radius:8px; white-space:pre-wrap; line-height:1.8; border-left:4px solid var(--success-color); color:var(--text-primary);">
${currentFeedbackData.correctedText}
    </div>
  `;
}

function toggleFeedbackView(mode) {
  const rubricsGrid = document.getElementById("rubrics-grid-view");
  const diffBox = document.getElementById("comparison-diff-view");
  const emptyState = document.getElementById("feedback-empty-state");
  
  if (emptyState.style.display !== "none") return; // Nothing to toggle if empty
  
  if (mode === "mode-rubrics") {
    rubricsGrid.style.display = "flex";
    diffBox.style.display = "none";
  } else {
    rubricsGrid.style.display = "none";
    diffBox.style.display = "block";
    renderComparisonDiff(); // Refresh to catch modifications
  }
}

/* =========================================================================
   TEACHER MODE & SETTINGS LOGIC
   ========================================================================= */
function setupTeacherModal() {
  const modal = document.getElementById("teacher-modal");
  const btnOpen = document.getElementById("teacher-mode-btn");
  const btnClose = document.getElementById("teacher-close-btn");
  const btnSave = document.getElementById("teacher-save-settings-btn");
  
  btnOpen.addEventListener("click", () => {
    modal.classList.add("active");
    btnOpen.classList.add("active");
  });
  
  const closeModal = () => {
    modal.classList.remove("active");
    btnOpen.classList.remove("active");
  };
  
  btnClose.addEventListener("click", closeModal);
  btnSave.addEventListener("click", () => {
    saveTeacherSettings();
    closeModal();
  });
  
  // Dynamic validation helper: If key is added, show hint
  const apiKeyInput = document.getElementById("teacher-api-key");
  apiKeyInput.addEventListener("input", (e) => {
    const hasKey = e.target.value.trim().length > 0;
    document.getElementById("ai-generator-hint").style.display = hasKey ? "block" : "none";
  });
  
  // Custom Book submit form
  const addBookForm = document.getElementById("add-book-form");
  addBookForm.addEventListener("submit", handleAddCustomBook);
}

function saveTeacherSettings() {
  const keyInput = document.getElementById("teacher-api-key").value.trim();
  geminiApiKey = keyInput;
  
  if (keyInput) {
    localStorage.setItem("gemini_api_key", keyInput);
    updateApiStatus(true);
    alert("선생님 설정이 완벽하게 저장되었습니다. (Gemini Live Mode Active)");
  } else {
    localStorage.removeItem("gemini_api_key");
    updateApiStatus(false);
    alert("선생님 설정이 저장되었습니다. (Simulation Mode Active)");
  }
}

function updateApiStatus(isActive) {
  const dot = document.getElementById("api-status-dot");
  const txt = document.getElementById("api-status-text");
  
  if (isActive) {
    dot.classList.add("active");
    txt.textContent = "연동 상태: 실시간 연동 (Gemini AI Active)";
    txt.style.color = "var(--success-color)";
  } else {
    dot.classList.remove("active");
    txt.textContent = "연동 상태: 시뮬레이션 모드 (Offline Mock Engine)";
    txt.style.color = "var(--text-secondary)";
  }
}

function handleAddCustomBook(e) {
  e.preventDefault();
  
  const title = document.getElementById("book-title").value.trim();
  const author = document.getElementById("book-author").value.trim();
  const desc = document.getElementById("book-desc").value.trim() || `${title}은 흥미롭고 교훈이 넘치는 어린이 책입니다.`;
  const chTitle = document.getElementById("book-chapter-title").value.trim();
  const chContent = document.getElementById("book-chapter-content").value.trim();
  const quizQ = document.getElementById("book-quiz-q").value.trim();
  
  const opt0 = document.getElementById("book-quiz-opt0").value.trim();
  const opt1 = document.getElementById("book-quiz-opt1").value.trim();
  const opt2 = document.getElementById("book-quiz-opt2").value.trim();
  const opt3 = document.getElementById("book-quiz-opt3").value.trim();
  const correctIdx = parseInt(document.getElementById("book-quiz-correct").value);
  
  const charName = document.getElementById("book-char-name").value.trim();
  const charEmoji = document.getElementById("book-char-emoji").value.trim() || "👦";
  const charGreeting = document.getElementById("book-char-greeting").value.trim() || `안녕! 나는 ${title}의 ${charName}이야!`;
  
  const newBookId = `custom-${Date.now()}`;
  
  const newBook = {
    id: newBookId,
    title: title,
    author: author,
    genre: "동화 / 신규등록",
    coverColor: "linear-gradient(135deg, #60a3bc 0%, #3c6382 100%)",
    coverIcon: charEmoji,
    description: desc,
    chapters: [
      {
        id: `ch-1-${newBookId}`,
        title: chTitle,
        content: chContent
      }
    ],
    quizzes: [
      {
        id: `q-1-${newBookId}`,
        question: quizQ,
        options: [opt0, opt1, opt2, opt3],
        correctIndex: correctIdx,
        sourceChapter: chTitle,
        sourceContext: chContent // Shows content as verification context!
      }
    ],
    characters: [
      {
        id: `char-1-${newBookId}`,
        name: charName,
        avatar: charEmoji,
        greeting: charGreeting,
        tags: ["신규", "주인공"],
        suggestedQuestions: [
          `안녕! ${charName}, 주인공을 만나 반가워.`,
          "책에서 네 역할을 간단히 소개해 줘.",
          "앞으로 우리 친구가 되어 주겠니?"
        ],
        offlineDialog: {
          "안녕": `안녕! 독자 친구! 나를 새로 만들어 준 선생님과 너에게 고마운 마음이야.`,
          "역할": `나는 이 이야기 속에서 다양한 활약을 한단다. 본문 챕터를 정성껏 읽어 주겠니?`,
          "친구": `그럼! 우린 벌써 소중한 친구 사이가 된걸!`,
          "기본": `와, 5학년 독자답게 아주 명석한 질문이구나. 이 이야기가 전하는 따뜻한 메시지에 깊이 귀 기울여 주렴!`
        }
      }
    ],
    essayTemplates: [
      {
        title: `${title} 감상문 (초안)`,
        description: "선생님이 새로 등록한 연습용 기본 에세이 템플릿",
        text: `${title}은 아주 인상적인 도서였다. 주인공인 ${charName}의 삶을 보면서 많은 생각을 했다. 그런데 글짓기는 어려운 거 같다. 안녕히계새요처럼 맞춤법도 자꾸 틀린다. 양심이 없는 노양심 행동은 하지 않고 앞으로 남을 속이지 않고 정직하게 살것이다.`,
        expectedFeedback: {
          rubrics: {
            paragraphing: {
              score: "2/3",
              eval: "문단 구분이 명확하지 않고 한 문단에 서론과 결론이 같이 들어가 있습니다. 글이 조금 길어질 때 줄바꿈을 적용해 주세요.",
              details: [
                { type: "paragraph-break", offset: 80, text: "[문단 줄바꿈 추천]: '그런데 글짓기는...' 앞에서 전개 문단 구분을 추천합니다." }
              ]
            },
            completeness: {
              score: "2/3",
              eval: "인상 깊은 다짐이 들어가 있으나, 책의 구체적인 상황 묘사나 주인공과의 갈등이 누락되어 감상의 깊이가 약간 아쉽습니다.",
              details: [
                { type: "suggest-add", text: `책 속에서 ${charName}이 겪은 중심 사건 하나를 자세히 추가해 보십시오.` }
              ]
            },
            refining: {
              score: "2/3",
              eval: "비공식 단어인 '노양심'과 같은 조어가 섞여 있어 다소 부적절합니다.",
              details: [
                { type: "replace", text: "노양심", replacement: "양심이 없는", reason: "인터넷 줄임말 대체" }
              ]
            },
            spelling: {
              score: "2/3",
              eval: "의존명사 띄어쓰기와 몇몇 오탈자가 확인되었습니다.",
              details: [
                { original: "안녕히계새요", corrected: "안녕히 계세요", reason: "철자 맞춤법 규정" },
                { original: "살것이다", corrected: "살 것이다", reason: "의존명사 띄어쓰기" }
              ]
            }
          },
          correctedText: `  ${title}을 읽고 참 인상 깊은 생각들이 들었다. 특히 주인공 ${charName}의 대담하고 성실한 행동을 마주하며 내 삶에 어떤 교훈이 되는지 깊이 돌아보는 계기가 되었다.\n\n  생각해 보면 일상 속에서 종종 사소한 일로 갈등을 겪거나, 정직하지 못한 선택을 하고 싶은 순간들이 온다. 그러나 양심을 어기는 행동은 당장 편할지 몰라도 두고두고 내 마음을 아프게 한다는 사실을 다시금 새기게 되었다.\n\n  앞으로도 나는 ${charName}처럼 어떤 상황에서도 맑은 눈빛과 정직한 신념을 간직한 채, 남을 속이지 않고 떳떳하게 살아가겠다고 굳게 다짐했다.`
        }
      }
    ]
  };
  
  // Add to state and save to localstorage
  const customBooks = localStorage.getItem("custom_books");
  let customBooksList = [];
  if (customBooks) {
    try {
      customBooksList = JSON.parse(customBooks);
    } catch (e) {
      customBooksList = [];
    }
  }
  customBooksList.push(newBook);
  localStorage.setItem("custom_books", JSON.stringify(customBooksList));
  
  // Reload
  loadBooksData();
  
  // Select new book
  selectBook(newBookId);
  
  // Reset form
  addBookForm.reset();
  document.getElementById("ai-generator-hint").style.display = "none";
  
  // Feedback
  alert(`새 도서 《${title}》이 데이터베이스에 안전하게 추가되었습니다. 퀴즈와 대화 캐릭터가 즉시 활성화됩니다!`);
}

/* =========================================================================
   UTILITIES
   ========================================================================= */
function getCurrentTimeString() {
  const now = new Date();
  let hours = now.getHours();
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? '오후' : '오전';
  hours = hours % 12;
  hours = hours ? hours : 12; // 0 should be 12
  return `${ampm} ${hours}:${minutes}`;
}
