/* 日文歌練習室：使用 IndexedDB 將 MP3 與歌詞保存在本機 */
const DB_NAME = "JapaneseMusicLab";
const DB_VERSION = 1;
let db;
let currentSongId = null;
let currentSong = null;
let audioUrl = null;
let activeLine = -1;

const $ = (id) => document.getElementById(id);
const audio = $("audio");

// 建立本機資料庫，不會將歌曲上傳到雲端。
function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("songs")) {
        database.createObjectStore("songs", { keyPath: "id", autoIncrement: true });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function store(mode = "readonly") {
  return db.transaction("songs", mode).objectStore("songs");
}
function getAllSongs() {
  return new Promise((resolve, reject) => {
    const req = store().getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function saveSong(song) {
  return new Promise((resolve, reject) => {
    const req = store("readwrite").put(song);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function deleteSongById(id) {
  return new Promise((resolve, reject) => {
    const req = store("readwrite").delete(id);
    req.onsuccess = resolve;
    req.onerror = () => reject(req.error);
  });
}

// 解析標準 LRC 時間標記，例如 [00:12.50]歌詞。
function parseLrc(text) {
  const result = [];
  for (const raw of text.split(/\r?\n/)) {
    const match = raw.match(/^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)$/);
    if (!match) continue;
    const fraction = match[3] ? Number("0." + match[3]) : 0;
    const time = Number(match[1]) * 60 + Number(match[2]) + fraction;
    result.push({ time, jp: match[4].trim(), kana: "", romaji: "", translation: "" });
  }
  return result.sort((a,b) => a.time - b.time);
}

async function refreshSongList() {
  const songs = await getAllSongs();
  const host = $("songList");
  host.innerHTML = "";
  if (!songs.length) {
    host.innerHTML = '<p class="hint">目前還沒有歌曲。新增一首 MP3 開始練習。</p>';
    return;
  }
  songs.forEach(song => {
    const row = document.createElement("div");
    row.className = "song-item";
    const meta = document.createElement("div");
    meta.className = "song-meta";
    const title = document.createElement("strong");
    title.textContent = song.title;
    const artist = document.createElement("small");
    artist.textContent = song.artist || "未填寫歌手";
    meta.append(title, artist);
    const button = document.createElement("button");
    button.textContent = "播放／編輯";
    button.onclick = () => loadSong(song.id);
    row.append(meta, button);
    host.append(row);
  });
}

async function loadSong(id) {
  const songs = await getAllSongs();
  currentSong = songs.find(song => song.id === id);
  if (!currentSong) return;
  currentSongId = id;
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = URL.createObjectURL(currentSong.audioBlob);
  audio.src = audioUrl;
  $("nowTitle").textContent = currentSong.title;
  $("nowArtist").textContent = currentSong.artist || "";
  $("deleteSong").disabled = false;
  activeLine = -1;
  renderLyrics();
  renderEditor();
}

function renderLyrics() {
  const host = $("lyrics");
  host.innerHTML = "";
  const lines = currentSong?.lyrics || [];
  if (!lines.length) {
    host.innerHTML = '<p class="hint">尚無歌詞。可在下方新增歌詞，或匯入 LRC。</p>';
    return;
  }
  lines.forEach((line, index) => {
    const block = document.createElement("div");
    block.className = "lyric-line" + (index === activeLine ? " active" : "");
    block.onclick = () => { audio.currentTime = Number(line.time) || 0; audio.play(); };
    const jp = document.createElement("div"); jp.className = "jp"; jp.textContent = line.jp || "";
    const kana = document.createElement("div"); kana.className = "kana"; kana.textContent = line.kana || "";
    const romaji = document.createElement("div"); romaji.className = "romaji"; romaji.textContent = line.romaji || "";
    const translation = document.createElement("div"); translation.className = "translation"; translation.textContent = line.translation || "";
    block.append(jp, kana, romaji, translation);
    host.append(block);
  });
}

function renderEditor() {
  const host = $("editor");
  host.innerHTML = "";
  if (!currentSong) { host.innerHTML = '<p class="hint">請先選擇或新增歌曲。</p>'; return; }
  (currentSong.lyrics || []).forEach((line, index) => {
    const card = document.createElement("div");
    card.className = "editor-row";
    card.dataset.index = index;
    card.innerHTML = `
      <div class="row-top">
        <label>時間（秒）<input data-field="time" type="number" min="0" step="0.01"></label>
        <label>日文原文<input data-field="jp" type="text"></label>
        <button type="button" data-action="remove">刪除這句</button>
      </div>
      <div class="fields">
        <label>平假名<input data-field="kana" type="text"></label>
        <label>羅馬拼音<input data-field="romaji" type="text"></label>
        <label>中文翻譯<input data-field="translation" type="text"></label>
      </div>`;
    card.querySelectorAll("[data-field]").forEach(input => {
      input.value = line[input.dataset.field] ?? "";
      input.addEventListener("input", () => {
        currentSong.lyrics[index][input.dataset.field] = input.dataset.field === "time" ? Number(input.value) : input.value;
      });
    });
    card.querySelector('[data-action="remove"]').onclick = () => {
      currentSong.lyrics.splice(index, 1);
      renderEditor(); renderLyrics();
    };
    host.append(card);
  });
}

$("addSong").onclick = async () => {
  const file = $("audioFile").files[0];
  if (!file) { $("addStatus").textContent = "請先選擇 MP3 音樂檔。"; return; }
  const title = $("songTitle").value.trim() || file.name.replace(/\.[^.]+$/, "");
  let lyrics = [];
  const lrc = $("lrcFile").files[0];
  if (lrc) lyrics = parseLrc(await lrc.text());
  const song = { title, artist: $("songArtist").value.trim(), audioBlob: file, lyrics };
  const id = await saveSong(song);
  $("addStatus").textContent = "已儲存到這台裝置。";
  $("songTitle").value = ""; $("songArtist").value = "";
  $("audioFile").value = ""; $("lrcFile").value = "";
  await refreshSongList();
  await loadSong(id);
};
$("refreshSongs").onclick = refreshSongList;
$("addLine").onclick = () => {
  if (!currentSong) { $("lyricStatus").textContent = "請先選擇歌曲。"; return; }
  currentSong.lyrics.push({ time: audio.currentTime || 0, jp: "", kana: "", romaji: "", translation: "" });
  currentSong.lyrics.sort((a,b) => a.time - b.time);
  renderEditor(); renderLyrics();
};
$("saveLyrics").onclick = async () => {
  if (!currentSong) { $("lyricStatus").textContent = "請先選擇歌曲。"; return; }
  currentSong.lyrics.sort((a,b) => Number(a.time) - Number(b.time));
  await saveSong(currentSong);
  renderEditor(); renderLyrics();
  $("lyricStatus").textContent = "歌詞已儲存。";
};
$("deleteSong").onclick = async () => {
  if (!currentSongId || !confirm("確定刪除這首歌曲及其本機歌詞嗎？")) return;
  await deleteSongById(currentSongId);
  currentSongId = null; currentSong = null;
  audio.pause(); audio.removeAttribute("src"); audio.load();
  $("nowTitle").textContent = "尚未選擇歌曲"; $("nowArtist").textContent = "";
  $("deleteSong").disabled = true;
  renderLyrics(); renderEditor(); await refreshSongList();
};
$("speed").onchange = () => { audio.playbackRate = Number($("speed").value); };

// 依播放時間切換目前歌詞；勾選單句循環時，在下一句開始前跳回本句。
audio.addEventListener("timeupdate", () => {
  if (!currentSong?.lyrics?.length) return;
  const lines = currentSong.lyrics;
  let index = -1;
  for (let i = 0; i < lines.length; i++) {
    if (Number(lines[i].time) <= audio.currentTime) index = i;
    else break;
  }
  if (index !== activeLine) {
    activeLine = index;
    renderLyrics();
  }
  if ($("loopLine").checked && activeLine >= 0 && lines[activeLine + 1]) {
    if (audio.currentTime >= Number(lines[activeLine + 1].time)) audio.currentTime = Number(lines[activeLine].time);
  }
});

(async function init() {
  try {
    db = await openDatabase();
    await refreshSongList();
    if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
      navigator.serviceWorker.register("./service-worker.js").catch(() => {});
    }
  } catch (error) {
    alert("無法開啟本機資料庫，請使用 Safari 或其他支援 IndexedDB 的瀏覽器。");
    console.error(error);
  }
})();
