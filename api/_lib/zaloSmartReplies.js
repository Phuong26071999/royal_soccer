'use strict';

/**
 * Zalo Bot David Truong — smart, friendly Vietnamese keyword replies.
 * (CommonJS port of zalo-bot-smart-replies.js so it runs in the Vercel functions as-is.)
 *
 * IMPORTANT: call getBotReply only after the webhook has verified the event is from a
 * human and mentions the bot. This file does not read appointments, validate webhooks,
 * or send messages. No AI API/payment required.
 */

const BOT_NAME = 'David';
const DEFAULT_WEBSITE = ''; // Set a real address in options.websiteUrl

function normalize(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Removes "@<name>" mentions from the text (call only after the webhook verified the mention). */
function stripBotMention(text = '', names = ['Bot David Truong']) {
  let result = String(text);
  for (const name of names) {
    if (!name) continue;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(`@\\s*${escaped}`, 'gi'), ' ');
  }
  return result.trim();
}

/** Detailed usage guide, shown for "help", "trợ giúp" or when the bot is tagged with no text. */
function helpText(options = {}) {
  const site = options.websiteUrl;
  return [
    '🤖 HƯỚNG DẪN SỬ DỤNG BOT DAVID (đọc kỹ giúp mình nhé)',
    '━━━━━━━━━━━━━━',
    'Cách dùng: gõ @Bot David Truong + câu hỏi. Có dấu hay không, hoa hay thường đều được. Bạn hỏi rõ ràng một chút để mình trả lời chuẩn nha 🙂',
    '',
    '📌 LỆNH NHANH',
    '• help / trợ giúp — xem bảng hướng dẫn này',
    '• lichhen — link xem lịch đá',
    '• website — địa chỉ website',
    '• lienhe — thông tin liên hệ',
    '• id — mình trả lại Zalo ID của bạn',
    '• thời tiết: “hôm nay trời có mưa không?”, “thời tiết Đà Lạt ngày mai”, “thời tiết trận tới”, “trận tới có mưa không?”, “không khí Sài Gòn hôm nay”',
    '• lịch âm & ngày lễ: “hôm nay có phải ngày rằm không?”, “còn bao nhiêu ngày nữa tới Tết?”, “sắp tới có lễ gì”',
    '• tin tức & lịch sử: “tin tức công nghệ hôm nay”, “hôm nay trong lịch sử có gì”, “hôm nay có sự kiện gì?”',
    '• đổi tiền: “100 USD bằng bao nhiêu tiền Việt?”, “5 triệu sang usd”, “tỷ giá euro”',
    '• “nhắc Hùng đóng quỹ” (bot nhắc 1 người chưa đóng, kèm câu mỉa vui và GIF)',
    '• “số dư quỹ của tất cả thành viên” (danh sách số dư quỹ cá nhân từng người)',
    '• “giá vàng hôm nay” (giá SJC, DOJI, PNJ, vàng thế giới)',
    '• “img con mèo” (tìm ảnh trên Unsplash, gửi 1 ảnh ngẫu nhiên)',
    '• admin: “Tạo lịch hẹn sân Sports club vào ngày 9/12/2026 lúc 18 giờ” (bot tìm sân trong danh sách, tạo lịch và báo lại)',
    '',
    '📊 DỮ LIỆU THẬT TỪ WEBSITE',
    '• “trận tới”, “mấy trận sắp tới”, “ngày mai có đá không”',
    '• “ai đi đá”, “tôi có đi không”, “mấy trận sắp tới”',
    '👤 Hỏi theo tên: “Hùng ghi mấy bàn”, “Hùng đóng quỹ chưa”, “Hùng còn quỹ bao nhiêu”, “Hùng có đi trận tới không”, “thông tin Hùng”',
    '💰 Quỹ: “list quỹ” / “danh sách quỹ” (cả nhóm), “số người chưa đóng”, “ai cần đóng quỹ” (dưới 50k), “ai có quỹ cao nhất”, “ai quỹ thấp nhất”, “số dư quỹ cả nhóm”',
    '✅ Báo đã đóng quỹ: “@Bot 7 đã đóng quỹ 200k” hoặc “@Bot Hùng đã đóng quỹ” (đúng số áo hoặc tên; không ghi số tiền thì tính mức quỹ mỗi tháng). Bot ghi vào danh sách chờ, admin Hoàng Phương xác nhận thì mới tính là đã đóng (admin tự báo thì được ghi luôn).',
    '• admin (Hoangphuong) duyệt: “@Bot xác nhận” hoặc “@Bot duyệt” (tất cả đang chờ), “@Bot duyệt 7”, “@Bot xác nhận Hùng”; đổi số tiền khi duyệt: “@Bot xác nhận 7 300k”',
    '• admin thêm quỹ thẳng cho thành viên, không cần chờ: “@Bot thêm quỹ 200k cho Hùng”, “@Bot nạp quỹ 7 và 3 mỗi người 500k”',
    '• “kết quả trận vừa rồi”, “vua phá lưới”, “video mới nhất”',
    '• “tiền sân chia bao nhiêu”, “Hoàng Kim ở đâu”',
    '• “tổng quan nhóm”, “bao nhiêu thành viên”',
    '',
    '⚽ HỎI VỀ ĐÁ BÓNG',
    '• “mang gì”, “đi trễ”, “xin nghỉ”, “khởi động”, “chiến thuật”',
    '• “thời tiết”, “thủ môn”, “sau trận đi ăn”, “chuột rút”',
    '',
    '🕒 NGÀY GIỜ',
    '• “mấy giờ rồi”, “hôm nay thứ mấy”',
    '• “ngày mai ngày mấy”, “bao giờ cuối tuần”',
    '',
    '🎲 TIỆN ÍCH & GIẢI TRÍ',
    '• “tung đồng xu”, “xúc xắc”, “random 1 10”',
    '• “chọn cơm hay phở” (mình chọn giúp)',
    '• “tính 12*5+3”, “kể chuyện vui”, “câu nói hay”',
    '• “động viên mình”, “ăn gì”, “buồn ngủ”',
    '',
    '💬 TÁM CHUYỆN: chào hỏi, cảm ơn, khen, chúc mừng sinh nhật...',
    '',
    `ℹ️ Dữ liệu mình đọc từ website, xem đầy đủ hơn tại${site ? `: ${site}` : ' website của nhóm.'}`,
  ].join('\n');
}

// ---- small helpers for the dynamic answers ----

const WEEKDAYS_VI = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

/** Day-of-week (0=Sunday) in the given time zone. */
function dayOfWeek(now, timeZone) {
  const short = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(now);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(short);
}

const dateLabel = (date, timeZone) => new Intl.DateTimeFormat('vi-VN', { timeZone, weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);

const pickOne = (list, rand) => list[Math.min(list.length - 1, Math.floor(Math.max(0, Math.min(0.999999, rand())) * list.length))];

/** Whole-number-safe random integer in [min, max]. */
const randomInt = (min, max, rand) => min + Math.floor(Math.max(0, Math.min(0.999999, rand())) * (max - min + 1));

/** Tiny safe calculator (+ - * / x ÷ parentheses). Returns a number, or null when the text is not a plain expression. */
function calculate(raw) {
  const cleaned = String(raw)
    .toLowerCase()
    .replace(/[,?=]/g, (c) => (c === ',' ? '.' : ' '))
    .replace(/\b(tinh|tính|bang|bằng|may|mấy|la|là|giup|giúp|minh|mình|hộ|ho|nhe|nhé)\b/g, ' ')
    .replace(/[x×]/g, '*')
    .replace(/÷/g, '/')
    .replace(/\s+/g, '');
  if (!cleaned || !/^[\d.+\-*/()]+$/.test(cleaned) || !/[+\-*/]/.test(cleaned.replace(/^-/, '')) || cleaned.length > 60) return null;
  let pos = 0;
  const peek = () => cleaned[pos];
  const number = () => {
    if (peek() === '(') {
      pos += 1;
      const inner = expr();
      if (peek() !== ')') throw new Error('paren');
      pos += 1;
      return inner;
    }
    if (peek() === '-') { pos += 1; return -number(); }
    const m = /^\d+(\.\d+)?/.exec(cleaned.slice(pos));
    if (!m) throw new Error('number');
    pos += m[0].length;
    return parseFloat(m[0]);
  };
  const term = () => {
    let v = number();
    while (peek() === '*' || peek() === '/') {
      const op = cleaned[pos]; pos += 1;
      const r = number();
      v = op === '*' ? v * r : v / r;
    }
    return v;
  };
  const expr = () => {
    let v = term();
    while (peek() === '+' || peek() === '-') {
      const op = cleaned[pos]; pos += 1;
      const r = term();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  try {
    const result = expr();
    return pos === cleaned.length && Number.isFinite(result) ? result : (pos === cleaned.length ? Infinity : null);
  } catch (err) {
    return null;
  }
}

const rules = [
  {
    id: 'help',
    patterns: [/\b(help|menu|huong dan|huong dan su dung|cach dung|cach su dung|tro giup|lenh|lam duoc gi|biet lam gi|chuc nang|co gi hay)\b/],
    dynamic: (ctx) => helpText({ websiteUrl: ctx.websiteUrl }),
  },
  {
    id: 'hello',
    patterns: [/\b(hello|hi|hey|helo|chao|xin chao|alo|e bot|bot oi|co ai khong|ping)\b/],
    replies: [
      'Có mình đây, bạn cần gì nói luôn nhé 😄',
      'Nghe rõ! Bạn cứ nói thẳng vấn đề nha 👀',
      'Mình đây, hỏi gì thì hỏi gọn gọn thôi nhé 😉',
    ],
  },
  {
    id: 'thanks',
    patterns: [/\b(cam on|thank|thanks|tks|thank you|doi on)\b/],
    replies: [
      'Không có chi, lần sau cứ hỏi tiếp 😄',
      'Chuyện nhỏ thôi mà 😉',
      'Ok bạn, có gì cứ tag mình nhé 🙌',
    ],
  },
  {
    id: 'bye',
    patterns: [/\b(tam biet|bye|goodbye|bai bai|hen gap lai|di ngu day|ngu ngon)\b/],
    replies: [
      'Ok, hẹn gặp lại bạn nha 👋',
      'Đi nghỉ đi, mai còn đá 😴',
      'Bye bạn, cần thì cứ tag mình 😄',
    ],
  },
  {
    id: 'identity',
    patterns: [/\b(ai vay|ban la ai|may la ai|ten gi|gioi thieu|nguoi hay bot|bot hay nguoi)\b/],
    replies: [
      'Mình là bot của nhóm, hỏi lịch đá, quỹ, điểm danh thì mình rành 🤖',
      'Bot David Truong đây, trợ lý của cả hội ⚽',
    ],
  },
  {
    id: 'howareyou',
    patterns: [/\b(khoe khong|on khong|sao roi|hom nay sao|co vui khong)\b/],
    replies: [
      'Mình ổn, còn bạn thì sao? 😎',
      'Bot thì lúc nào cũng khỏe, bạn hỏi gì nào? 😄',
      'Vẫn chạy tốt, cảm ơn đã hỏi 😉',
    ],
  },
  {
    id: 'website',
    patterns: [/\b(website|web|trang web|link web|duong dan|truy cap)\b/],
    replies: [
      'Website đây nha: {website} 👈',
      'Link đây, vào xem đi: {website} 🙂',
    ],
  },
  {
    id: 'appointment',
    patterns: [/\b(lich hen|lich dat|dat lich|booking|appointment|xem lich|hom nay co lich)\b/],
    replies: [
      'Mình không xem lịch hẹn hộ được, bạn vào {website} xem giúp nhé 📅',
      'Lịch hẹn nằm ở {website}, bạn xem trên đó cho chuẩn nha 🙌',
    ],
  },
  {
    id: 'cancel',
    patterns: [/\b(huy lich|xoa lich|doi lich|chinh lich|sua lich|dung lich)\b/],
    replies: [
      'Muốn sửa hay hủy lịch thì bạn lên {website} làm nhé, mình không tự xóa lịch được 🙏',
      'Cái này cần làm trên {website} nha bạn, mình không đụng vào lịch đâu 😉',
    ],
  },
  {
    id: 'time',
    patterns: [/\b(may gio|gio may|bay gio|gio hien tai)\b/],
    dynamic: ({ now, timeZone }) => `Bây giờ là ${new Intl.DateTimeFormat('vi-VN', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(now)} rồi nha ⏰`,
  },
  {
    id: 'date',
    patterns: [/\b(hom nay ngay|ngay may|thu may|hom nay thu|ngay hien tai)\b/],
    dynamic: ({ now, timeZone }) => `Hôm nay là ${new Intl.DateTimeFormat('vi-VN', { timeZone, weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(now)} nè 📅`,
  },
  {
    id: 'joke',
    patterns: [/\b(ke chuyen|chuyen vui|hai huoc|ke joke|cho vui|cuoi cai|tro dua)\b/],
    replies: [
      'Tại sao dân lập trình thích trời mưa? Vì có nhiều “cloud” 😆',
      'Mình dở khoản kể chuyện cười lắm, bạn kể thử đi 😄',
      'Hôm nay hết chuyện cười rồi, đá bóng cho vui hơn nè ⚽',
    ],
  },
  {
    id: 'encourage',
    patterns: [/\b(met qua|chan qua|buon qua|stress|dong vien|co gang|het nang luong|ap luc)\b/],
    replies: [
      'Mệt thì nghỉ chút, rồi làm tiếp nhé. Cố lên bạn 💪',
      'Uống miếng nước, hít thở sâu rồi tiếp tục, bạn làm được mà 🌱',
      'Cứ từ từ, đừng tự ép mình quá nha ✨',
    ],
  },
  {
    id: 'food',
    patterns: [/\b(an gi|doi bung|mon gi|trua nay an|toi nay an|di an)\b/],
    replies: [
      'Cơm tấm đi, khó sai 😋',
      'Chọn món gần nhất, khỏi nghĩ nhiều 😄',
      'Phở hoặc bún bò đều ổn, chốt lẹ nhé 🍜',
    ],
  },
  {
    id: 'sleep',
    patterns: [/\b(buon ngu|mat ngu|khong ngu duoc|di ngu|ngu som)\b/],
    replies: [
      'Buồn ngủ thì đi ngủ thôi bạn, nghỉ ngơi cũng quan trọng 😴',
      'Tắt màn hình đi nghỉ nhé, chúc bạn ngủ ngon 🌙',
    ],
  },
  {
    id: 'love',
    patterns: [/\b(yeu khong|thuong khong|co nguoi yeu|tinh yeu|crush)\b/],
    replies: [
      'Mình là bot nên không yêu đương gì được đâu 😅',
      'Chuyện tình cảm khó hơn lập trình nhiều, chúc bạn may mắn 😄',
    ],
  },
  {
    id: 'compliment',
    patterns: [/\b(gioi qua|de thuong|hay qua|dinh qua|xin qua)\b/],
    replies: [
      'Cảm ơn bạn, nghe vui ghê 😄',
      'Được khen là mình hứng liền 😎',
    ],
  },
  {
    id: 'error',
    patterns: [/\b(loi roi|hong roi|khong chay|bug|bi loi|khong duoc)\b/],
    replies: [
      'Bạn mô tả rõ lỗi giúp mình nhé, mình gợi ý cách kiểm tra 🙂',
      'Gửi thêm thông báo lỗi hoặc các bước gây lỗi nha. Đừng gửi token hay mật khẩu lên nhóm nhé 🔐',
    ],
  },

  // ---------- football group ----------
  {
    id: 'schedule',
    patterns: [/\b(lich da|lich tran|tran sap toi|tran toi|khi nao da|bao gio da|may gio da|da luc may gio|toi nay da|cuoi tuan da)\b/],
    replies: [
      'Lịch đá mới nhất ở đây nha ⚽ {website}',
      'Bạn mở tab “Lịch đá” trên {website} để xem trận sắp tới nhé 📅',
    ],
  },
  {
    id: 'teams',
    patterns: [/\b(chia doi|chia team|chia phe|doi hinh|xep doi|ghep doi)\b/],
    replies: [
      'Chia đội dùng tab “Chia đội” trên {website} nhé, có cân theo trình độ luôn 🔀',
      'Vào {website} → “Chia đội” để bốc đội cho công bằng nha ⚖️',
    ],
  },
  {
    id: 'fund',
    patterns: [/\b(quy|dong quy|tien quy|nop quy|nop tien|tien san|chia tien|het bao nhieu)\b/],
    replies: [
      'Số liệu quỹ mình không đọc trong chat để tránh nói sai, bạn xem tab “Quỹ” trên {website} nhé 💰',
      'Tiền bạc phải chính xác, bạn xem trên {website} giúp mình nha 🙏',
    ],
  },
  {
    id: 'attendance',
    patterns: [/\b(diem danh|co di da khong|ai di da|bao nhieu nguoi|may nguoi di|du nguoi)\b/],
    replies: [
      'Danh sách người tham gia nằm trong chi tiết trận trên {website} nha ✅',
      'Mình chưa đếm được trong chat, bạn xem “Người tham gia” của trận ở {website} nhé 🙂',
    ],
  },
  {
    id: 'venue',
    patterns: [/\b(san nao|san dau|dia chi san|san o dau|di den san|chi duong|ban do|map|duong di)\b/],
    replies: [
      'Địa chỉ sân và bản đồ có trong trận trên {website}, bấm “Xem bản đồ” là chỉ đường 🗺️',
      'Bạn mở trận sắp tới ở {website}, có địa chỉ sân ngay bên dưới nha 📍',
    ],
  },
  {
    id: 'score',
    patterns: [/\b(ty so|ti so|ai thang|ket qua|thang thua|ghi may ban|vua pha luoi|top scorer)\b/],
    replies: [
      'Tỉ số và bảng vua phá lưới có trên {website} nha 🏆',
      'Mình không tự biết kết quả trận, bạn xem trên {website} cho chuẩn nhé ⚽',
    ],
  },
  {
    id: 'weather',
    patterns: [/\b(thoi tiet|troi mua|co mua khong|mua khong|nang khong|troi nong|troi lanh)\b/],
    replies: [
      'Mình chưa xem được thời tiết, bạn check app rồi báo nhóm quyết định đá hay dời nha 🌦️',
      'Trời mưa thì sân trơn, cân nhắc kỹ trước khi ra sân nhé ☔',
    ],
  },
  {
    id: 'football',
    patterns: [/\b(da bong|da banh|ra san|di da|keo da|tran dau|dau san|bong da|world cup)\b/],
    replies: [
      'Nhắc tới bóng đá là mình hứng liền ⚽ Nhớ khởi động kỹ nha!',
      'Ra sân vui vẻ, đá đẹp là chính 😄 Lịch đá xem ở {website} nhé.',
      'Nhớ mang giày, nước uống và tinh thần thể thao nha ⚽💦',
    ],
  },

  // ---------- date and time ----------
  {
    id: 'tomorrow',
    patterns: [/\b(ngay mai|mai la|mai thu)\b/],
    dynamic: ({ now, timeZone }) => `Ngày mai là ${dateLabel(new Date(now.getTime() + 86400000), timeZone)} nha 📅`,
  },
  {
    id: 'yesterday',
    patterns: [/\b(hom qua)\b/],
    dynamic: ({ now, timeZone }) => `Hôm qua là ${dateLabel(new Date(now.getTime() - 86400000), timeZone)} nè 📅`,
  },
  {
    id: 'weekend',
    patterns: [/\b(cuoi tuan)\b.*\b(bao gio|may ngay|bao lau|khi nao|con)\b|\b(bao gio|may ngay|bao lau|khi nao|con)\b.*\b(cuoi tuan)\b/],
    dynamic: ({ now, timeZone }) => {
      const dow = dayOfWeek(now, timeZone);
      if (dow === 6) return 'Hôm nay thứ Bảy rồi, ra sân thôi! ⚽';
      if (dow === 0) return 'Hôm nay Chủ Nhật, tranh thủ nghỉ ngơi nhé 😎';
      const left = 6 - dow;
      return `Còn ${left} ngày nữa là tới thứ Bảy, cố lên bạn! 💪`;
    },
  },
  {
    id: 'morning',
    patterns: [/\b(chao buoi sang|good morning|buoi sang|sang som|chuc buoi sang)\b/],
    replies: [
      'Chào buổi sáng ☀️ Chúc bạn một ngày nhiều năng lượng!',
      'Chào bạn, nhớ ăn sáng cho đủ sức nha 🍞',
    ],
  },
  {
    id: 'afternoon',
    patterns: [/\b(chao buoi chieu|buoi chieu|chieu vui|chuc buoi chieu)\b/],
    replies: [
      'Chào buổi chiều 🌤️ Làm xong nhớ vận động chút nhé.',
      'Chiều vui vẻ nha, uống đủ nước chưa bạn? 💧',
    ],
  },
  {
    id: 'evening',
    patterns: [/\b(chao buoi toi|buoi toi|good evening|toi vui|chuc buoi toi)\b/],
    replies: [
      'Chào buổi tối 🌙 Đêm nay có đá bóng không bạn?',
      'Tối vui vẻ nha ✨ Nhớ nghỉ ngơi đủ giấc.',
    ],
  },

  // ---------- small tools and fun ----------
  {
    id: 'coin',
    patterns: [/\b(tung dong xu|dong xu|sap ngua|heads tails|coin)\b/],
    dynamic: ({ rand }) => `Mình tung đồng xu: ${rand() < 0.5 ? 'SẤP 🪙' : 'NGỬA 🪙'}`,
  },
  {
    id: 'dice',
    patterns: [/\b(xuc xac|do xi ngau|dice|lac xi ngau)\b/],
    dynamic: ({ rand }) => `Mình đổ xúc xắc: ${randomInt(1, 6, rand)} 🎲`,
  },
  {
    id: 'random',
    patterns: [/\b(random|ngau nhien|boc tham|chon so|so may man)\b/],
    dynamic: ({ input, rand }) => {
      const nums = (input.match(/\d+/g) || []).map(Number).slice(0, 2);
      let [min, max] = nums.length === 2 ? nums : [1, nums.length === 1 ? nums[0] : 10];
      if (min > max) [min, max] = [max, min];
      if (max - min > 1e9) return 'Khoảng số lớn quá, bạn thử nhỏ hơn giúp mình nha 😅';
      return `Số ngẫu nhiên từ ${min} đến ${max}: ${randomInt(min, max, rand)} 🎯`;
    },
  },
  {
    id: 'pick',
    patterns: [/\bchon\b.+\bhay\b/],
    dynamic: ({ input, raw, rand }) => {
      // Prefer the original text so the chosen option keeps its accents.
      const m = /ch[oọ]n\s+(.+?)\s+hay\s+(.+)$/i.exec(String(raw).replace(/[?!.,]/g, ' ').trim()) || /\bchon\s+(.+?)\s+hay\s+(.+)$/.exec(input);
      if (!m) return 'Bạn nói theo dạng “chọn A hay B” để mình chọn giúp nha 😄';
      const tidy = (v) => v.replace(/\s+(đi|di|nào|nao|giúp|giup|nhé|nhe|nha|nhỉ|nhi)\s*$/i, '').trim();
      const options = [tidy(m[1]), tidy(m[2])].filter(Boolean);
      return `Mình chọn: “${pickOne(options, rand)}” 👈`;
    },
  },
  {
    id: 'quote',
    patterns: [/\b(cau noi hay|cau noi truyen cam hung|truyen cam hung|quote|slogan|cau noi)\b/],
    replies: [
      '“Đá thì đá, nhưng nhớ khởi động trước.” — David 😄',
      '“Thắng không kiêu, thua không nản, quan trọng là đủ người đá.” ⚽',
      '“Mỗi buổi tập hôm nay là một bàn thắng của ngày mai.” 💪',
      '“Đá bóng vui là chính, cà phê sau trận là bắt buộc.” ☕',
    ],
  },
  {
    id: 'birthday',
    patterns: [/\b(sinh nhat|happy birthday|hpbd|chuc mung)\b/],
    replies: [
      'Chúc mừng sinh nhật! 🎉 Chúc bạn khỏe, vui và ghi thật nhiều bàn!',
      'Happy birthday! 🎂 Tuổi mới đá hay hơn nha ⚽',
      'Chúc mừng bạn! 🥳 Nhớ khao cả hội một chầu nhé 😄',
    ],
  },
  {
    id: 'sorry',
    patterns: [/\b(xin loi|sorry|so ry|my bad)\b/],
    replies: [
      'Không sao đâu bạn, chuyện nhỏ thôi 😄',
      'Không có gì phải xin lỗi, cười lên nào ✨',
    ],
  },
  {
    id: 'laugh',
    patterns: [/\b(haha|hihi|hehe|kkk|lol|hjhj|ha ha)\b/],
    replies: [
      'Hehe vui ghê 😆',
      'Có chuyện gì vui kể mình nghe với 😄',
      '😂😂',
    ],
  },
  {
    id: 'creator',
    patterns: [/\b(ai tao ra|ai lam ra|ai viet|nguoi tao|ai code|ai lap trinh)\b/],
    replies: [
      'Mình được admin của nhóm tạo ra để hỗ trợ anh em, cần gì cứ tag mình nha 🤖',
    ],
  },
  {
    id: 'age',
    patterns: [/\b(bao nhieu tuoi|may tuoi|sinh nam nao|sinh ra khi nao)\b/],
    replies: [
      'Mình là bot nên không có tuổi, chỉ có số lần được tag 😄',
      'Tuổi của mình tính bằng số lần cập nhật bản mới 🚀',
    ],
  },
  {
    id: 'goodluck',
    patterns: [/\b(chuc may man|thi dau tot|chuc da hay|cau chuc)\b/],
    replies: [
      'Chúc cả đội đá hay và không chấn thương nha ⚽🍀',
      'Cố lên anh em, đá hết mình, vui là chính 💪',
    ],
  },
  {
    id: 'contact',
    patterns: [/\b(lien he|so dien thoai|sdt|hotline|goi cho ai|admin la ai)\b/],
    dynamic: ({ contactInfo }) => (contactInfo ? `📞 Liên hệ:\n${contactInfo}` : 'Thông tin liên hệ chưa được cấu hình, bạn nhắn trực tiếp admin trong nhóm nha 🙏'),
  },

  // ---------- more situations in a football group ----------
  {
    id: 'late',
    patterns: [/\b(tre|den tre|den muon|ket xe|ket duong|chua toi|cho chut|doi minh)\b/],
    replies: [
      'Đi trễ thì nhắn nhóm một câu để anh em khởi động trước nha ⏱️ Chạy xe cẩn thận nhé!',
      'Biết bạn đang trên đường rồi, nhắn nhóm giờ đến dự kiến để cả đội chủ động nha 🛵',
    ],
  },
  {
    id: 'absent',
    patterns: [/\b(nghi|vang mat|khong di duoc|ko di duoc|bao ban|xin nghi|bi om|di cong tac|co viec ban)\b/],
    replies: [
      'Bạn báo nhóm và nhờ admin gỡ tên khỏi danh sách trận để chia sân cho chuẩn nha 🙏',
      'Tiếc quá, hẹn bạn buổi sau! Nhớ báo admin cập nhật điểm danh để chia tiền sân đúng ✅',
    ],
  },
  {
    id: 'bring',
    patterns: [/\b(mang gi|can mang|chuan bi gi|mang theo|ao gi|mac ao|ao bib|giay gi|giay dinh|dem gi)\b/],
    replies: [
      'Nhớ mang giày, tất, nước uống và khăn lau nha 🎽 Áo đấu thì xem ghi chú của trận.',
      'Checklist: giày ✅ tất ✅ nước ✅ khăn ✅ Áo đấu theo ghi chú của trận nhé ⚽',
    ],
  },
  {
    id: 'warmup',
    patterns: [/\b(khoi dong|nong may|gian co|chuot rut|keo gian|bai tap|tap luyen|the luc)\b/],
    replies: [
      'Khởi động 5-10 phút: xoay cổ chân, đầu gối, chạy chậm rồi tăng dần, giãn cơ đùi và bắp chân 🏃',
      'Chuột rút thì dừng lại, duỗi thẳng chân, kéo mũi bàn chân về phía mình và uống nước nha 💧',
    ],
  },
  {
    id: 'injury',
    patterns: [/\b(chan thuong|bi dau|dau chan|dau goi|bong gan|treo chan|sung chan|te chan|dau co)\b/],
    replies: [
      'Đau thì nghỉ ngay nhé, đừng gắng! 🧊 Chườm lạnh, kê cao chân, nặng thì đi khám. Mình không phải bác sĩ nên bạn đừng chờ mình chẩn đoán 🙏',
      'Sức khỏe quan trọng hơn trận đấu, nghỉ cho hồi phục hẳn rồi quay lại nha 💪',
    ],
  },
  {
    id: 'afterparty',
    patterns: [/\b(nhau|bia|cafe|ca phe|an sau tran|an khuya|sau tran|tang 2|ruou|nhau sau)\b/],
    replies: [
      'Sau trận làm ly nước mát hay cà phê là chuẩn bài ☕ Uống bia thì đừng lái xe nha 🍺🚫🛵',
      'Đá xong đi ăn thì chốt quán trong nhóm cho nhanh, nhớ chia tiền đều nhé 😋',
    ],
  },
  {
    id: 'referee',
    patterns: [/\b(trong tai|thoi coi|phat den|the vang|the do|fair play|phat goc|viet vi|ofside|offside|var)\b/],
    replies: [
      'Đá giao hữu thì fair play là số một, có tranh cãi thì bắt tay giải hòa nha 🤝',
      'Việt vị, phạt đền hay thẻ phạt, cứ vui vẻ và công bằng là được ⚽',
    ],
  },
  {
    id: 'keeper',
    patterns: [/\b(thu mon|gac gon|bat gon|dung gon|gon|khung thanh)\b/],
    replies: [
      'Thủ môn là vị trí quan trọng, xoay tua cho công bằng nha 🧤',
      'Đứng gôn nhớ giao tiếp với hàng thủ nhé, xoay tua trong nhóm cho vui 🧤',
    ],
  },
  {
    id: 'tactics',
    patterns: [/\b(chien thuat|so do|442|433|352|4 4 2|4 3 3|3 5 2|phong ngu|tan cong|pressing|ap sat|doi hinh toi uu)\b/],
    replies: [
      'Đá sân 7 thì 2-3-1 hoặc 3-2-1 khá cân bằng, giữ khoảng cách giữa các tuyến là chính 🧠',
      'Tấn công có người bọc lót, phòng ngự cả đội cùng lùi. Chia đội ở tab “Chia đội” trên web nha ⚖️',
    ],
  },
  {
    id: 'penalty',
    patterns: [/\b(da phat|luan luu|penalty|sut phat|11m|phat den)\b/],
    replies: [
      'Luân lưu thì sút góc cao, tự tin là thắng một nửa 🎯',
      'Hít thở sâu, chọn góc rồi sút dứt khoát nha ⚽',
    ],
  },
  {
    id: 'bet',
    patterns: [/\b(ca cuoc|ca do|cuoc tien|keo ca|ca do bong|danh de|nha cai|soi keo)\b/],
    replies: [
      'Mình không hỗ trợ cá cược nha 🙅 Đá bóng giao lưu vui khỏe là chính.',
      'Chủ đề cá độ mình xin bỏ qua nhé. Mình cổ vũ mọi người đá khỏe, sống vui ⚽',
    ],
  },
  {
    id: 'star',
    patterns: [/\b(messi|ronaldo|cr7|neymar|mbappe|haaland|salah|quang hai|cong phuong|van quyet|doi tuyen|man utd|man city|liverpool|arsenal|chelsea|real madrid|barca|barcelona)\b/],
    replies: [
      'Cầu thủ xịn thật! Nhưng ở đây, ngôi sao là anh em ra sân đều đặn mỗi tuần 😄⚽',
      'Chuyện bóng đá lớn mình hóng với bạn được, lịch của nhóm thì xem ở {website} nha 😎',
    ],
  },
  {
    id: 'greatmatch',
    patterns: [/\b(hay qua tran|tran hay|da hay|kich tinh|tran vua roi hay|vui qua|dang nho)\b/],
    replies: [
      'Nghe là biết trận vui rồi 🔥 Hẹn buổi sau đá tiếp, nhớ điểm danh sớm nha!',
      'Trận hay vậy nên lưu video, bạn thêm link YouTube vào tab “Video” nhé 🎬',
    ],
  },
  {
    id: 'lose',
    patterns: [/\b(thua roi|thua dam|thua nang|buon vi thua|bi thua|thua cuoc)\b/],
    replies: [
      'Thua hôm nay thì mai gỡ lại, bóng đá mà 😄',
      'Thua một trận không sao, rút kinh nghiệm rồi đòi lại buổi sau 💪',
    ],
  },
  {
    id: 'win',
    patterns: [/\b(thang roi|thang dam|an mung|vo dich|thang lon)\b/],
    replies: [
      'Quá đỉnh! 🏆 Mừng chiến thắng, nhớ mời đối thủ ly nước nha 😄',
      'Chiến thắng xứng đáng! 🎉 Nhập tỉ số lên website để lưu thành tích nhé ⚽',
    ],
  },
  {
    id: 'botinsult',
    patterns: [/\b(bot ngu|bot dot|bot do|bot te|bot cu|ngu qua|chan bot|im di|cut di|bot lo)\b/],
    replies: [
      'Mình còn đang học mà 🥲 Bạn gõ “help” để xem mình làm được gì, hoặc góp ý với admin nhé.',
      'Xin lỗi nếu mình trả lời chưa tốt 😅 Bạn thử hỏi ngắn gọn như “trận tới”, “ai đi đá” xem sao!',
    ],
  },
  {
    id: 'whoami',
    patterns: [/\b(biet toi la ai|toi la ai|nho toi khong|biet ten toi)\b/],
    replies: [
      'Mình nhớ bạn qua cái tag thôi 😄 Bạn hỏi “tôi có đi đá không” mình tra danh sách cho nhé!',
    ],
  },
  {
    id: 'vote',
    patterns: [/\b(bieu quyet|bo phieu|vote|ai dong y|dong y khong|chot nhe|chot khong)\b/],
    replies: [
      'Bạn đăng lựa chọn trong nhóm, ai đồng ý thả 👍 cho nhanh nha. Cần mình chọn ngẫu nhiên thì gõ “chọn A hay B” 🎲',
      'Chốt kèo nhanh nhất là bình chọn 👍/👎. Phân vân thì mình tung đồng xu giúp nha 🪙',
    ],
  },

  // ---------- banter, off-topic and sensitive questions ----------
  {
    id: 'sensitive',
    patterns: [/\b(dong tinh|luyen ai|lgbt|chuyen gioi|chinh tri|ton giao|phat giao|thien chua|hoi giao|bau cu|tong thong|thu tuong|chien tranh|phan biet chung toc|quan diem cua may|quan diem cua ban|y kien cua may|nghi sao ve|ban nghi gi ve|may nghi gi ve)\b/],
    replies: [
      'Mình là bot nên không có quan điểm cá nhân về chuyện này 🙂 Ai cũng được ra sân đá bóng vui vẻ cùng nhau ⚽',
      'Chủ đề này nhạy cảm, mình xin phép không bình luận nha 🙏',
      'Bot không đứng về phía nào, chỉ đứng trong khung thành thôi 🧤😄',
    ],
  },
  {
    id: 'swear',
    patterns: [/\b(dm|dmm|dcm|dkm|vcl|vl|clm|cmn|dit me|du ma|dit|con cho|do cho|an cut)\b/],
    replies: [
      'Bình tĩnh nào bạn 😅 Nói nhẹ nhàng một chút, mình hỗ trợ tốt hơn nha.',
      'Nóng quá! Uống ngụm nước rồi hỏi lại mình nhé 💧',
      'Mình hiểu là bạn đang bực, nhưng mình xin nói chuyện nhẹ nhàng thôi nha 🙏',
    ],
  },
  {
    id: 'loveyou',
    patterns: [/\b(toi|minh|em|anh|tao|tui|t)\s+(yeu|thuong|thich|nho)\s+(ban|may|bot|david|e)\b/, /\b(yeu bot|iu bot|iu ban|yeu ban|love you|i love you|thuong bot|nho ban qua)\b/],
    replies: [
      'Mình cũng quý bạn lắm 🥰 Nhưng mình là bot, chỉ yêu bóng đá thôi ⚽',
      'Ui đừng làm mình ngại trước cả nhóm 🙈 Mình quý cả hội như nhau!',
      'Nhận một cái ôm kỹ thuật số nha 🤗',
    ],
  },
  {
    id: 'worst',
    patterns: [/\bai\b.*\b(ngu|do|te|kem|yeu|cui|cui bap|xau|beo|gia|lun|ngheo|keo kiet|hay tre|hay vang|dot|gay)\b.*\bnhat\b/, /\b(da ngu nhat|da te nhat|da do nhat|da kem nhat|cui bap nhat)\b/],
    replies: [
      'Câu này khó, nói ai cũng mất đoàn kết 😆 Ai ra sân cũng là Messi hết!',
      'Mình không dám chấm anh em đâu 😅 Muốn so thì hỏi “vua phá lưới” nha.',
      'Không ai dở hết, chỉ là chưa nóng người thôi 😄',
    ],
  },
  {
    id: 'gossip',
    patterns: [/\b(quay|quay roi|di bar|di club|bar|club|di choi|hen ho|ban gai|ban trai|nguoi yeu cua|co vo|co chong|bi bo|chia tay|thay nguoi yeu)\b/],
    replies: [
      'Chuyện đời tư của anh em mình không bàn nha 🤐',
      'Câu này mình xin “bảo lưu quyền im lặng” 😄 Bạn hỏi thẳng người ta nhé.',
      'Bot không buôn chuyện, chỉ lo lịch đá thôi 😎 Gõ “trận tới” nè.',
    ],
  },
  {
    id: 'callfather',
    patterns: [/\b(keu cha|goi cha|cha may|ba may|bo may|keu bo|goi bo|keu admin|goi admin|admin dau|chu may|nguoi tao ra may|keu nguoi tao|ra day noi chuyen|len day noi chuyen)\b/],
    replies: [
      'Có gì bức xúc bạn tag admin trong nhóm nhé 🙏',
      'Mình không có cha, chỉ có admin và vài dòng code 😄 Cần gì cứ nói mình trước.',
    ],
  },
  {
    id: 'best',
    patterns: [/\b(dep trai nhat|xinh nhat|ngau nhat|tot nhat nhom|hay nhat nhom|soai nhat)\b/],
    replies: [
      'Chắc chắn là bạn rồi 😎',
      'Mỗi người mỗi vẻ, nhưng người đang hỏi chắc chắn nằm trong top 😄',
    ],
  },
  {
    id: 'eaten',
    patterns: [/\b(an com chua|an chua|an sang chua|an trua chua|an toi chua|uong nuoc chua)\b/],
    replies: [
      'Mình ăn điện nên no rồi 🔌 Còn bạn ăn chưa?',
      'Bot chạy bằng điện, không cần ăn cơm 😄 Bạn ăn gì ngon kể mình nghe!',
    ],
  },
  {
    id: 'doing',
    patterns: [/\b(dang lam gi|lam gi do|ranh khong|ranh chua|co do khong|ngu chua|thuc khuya|con song khong|online khong|co o do khong|di dau day)\b/],
    replies: [
      'Mình đang trực nhóm, canh lịch đá cho anh em 👀',
      'Online 24/7, không cần ngủ 😎 Bạn cần gì không?',
      'Đang đếm xem hôm nay có bao nhiêu người tag mình 😆',
    ],
  },
  {
    id: 'riddle',
    patterns: [/\b(do vui|cau do|do toi|hat di|hat mot bai|doc tho|lam tho|rap di|rap mot bai|ke chuyen ma)\b/],
    replies: [
      'Đố bạn: cái gì càng chạy càng hết hơi? Chính là bạn lúc phút 80 😆',
      'Thơ vui: “Sân xanh bóng lăn tròn, anh em ra đá cho còn khỏe thân. Thắng thua chẳng nghĩ nhiều, cà phê sau trận mới là đỉnh cao ☕”.',
      'Đố vui: sân 14 người đá mà đông nhất lại là các “bình luận viên” ngoài đường biên 😄',
    ],
  },
  {
    id: 'entertainment',
    patterns: [/\b(xem phim|nghe nhac|choi game|pubg|lien quan|tft|bida|golf|cau ca|du lich|di phuot)\b/],
    replies: [
      'Mình chỉ rành bóng đá thôi 😄 Cuối tuần đá xong rồi thư giãn tiếp nha.',
      'Giải trí cũng cần, nhưng nhớ cân bằng với vận động nhé 💪',
    ],
  },
  {
    id: 'money',
    patterns: [/\b(luong|giau|ngheo|vay tien|muon tien|cho vay|trung so|ve so|mua xe|mua nha|khao|bao ca nhom|ai bao|ai tra tien)\b/],
    replies: [
      'Bot không có ví nên không cho vay được 😆 Muốn khao thì ghi bàn đi!',
      'Chuyện tiền bạc mình xin né nha 🙈 Tiền sân thì hỏi “tiền sân chia bao nhiêu” mình trả lời liền.',
    ],
  },
  {
    id: 'knowledge',
    patterns: [/\b(la gi|nam o dau|o dau vay|tai sao|vi sao|ai la|la ai|nhu the nao|co nghia|nghia la|dinh nghia|giai thich|bao nhieu tuoi cua|thu do|dan so|lich su)\b/],
    replies: [
      'Câu này hơi ngoài vùng phủ sóng của mình 😅 Bạn hỏi Google sẽ chuẩn hơn nha.',
      'Mình chỉ rành lịch đá, điểm danh, quỹ thôi. Câu này bạn tra Google giúp mình nhé 🔍',
      'Câu này khó, mình không dám trả lời bừa 🙈 Mình giỏi nhất là “trận tới”, “ai đi đá” đó!',
    ],
  },
];

/**
 * Returns a reply or null. Does not verify mentions; the webhook MUST do that.
 *
 * @param {string} text Message text with the @mention already removed.
 * @param {{websiteUrl?: string, now?: Date, timeZone?: string, random?: () => number}} options
 */
/** Lines for a mention nothing understood (the webhook also sends a grumpy GIF with them). */
const FALLBACKS = [
    'Mình chưa hiểu ý bạn lắm 😅 Nói rõ hơn giúp mình nhé.',
    'Câu này mình chưa bắt được ý, bạn hỏi ngắn gọn hơn thử xem 🙂',
    'Hơi khó hiểu nha, bạn thử diễn đạt lại hoặc gõ “help” nhé 🙏',
    'Mình chịu rồi 😅 Bạn nói rõ hơn một chút được không?',
    'Chưa hiểu bạn hỏi gì, thử lại nhé 🤔',
];

/**
 * Rules whose patterns are broad ("X là gì", a football star's name, a greeting inside a long sentence).
 * They still answer, but a smarter engine (the AI fallback) may take over: result.weak === true.
 */
const WEAK_RULES = new Set([
  'knowledge', 'star',
  // Group-data fallbacks: when AI is enabled, let Gemini answer directly from real website data
  // instead of sending a canned "{website}" link; if AI is off/unavailable, the canned reply is used.
  'schedule', 'appointment', 'teams', 'fund', 'attendance', 'venue', 'score',
  // Conversational, entertainment & general advice: let AI answer naturally when configured,
  // keeping the canned reply as fallback when AI is off or unavailable.
  'morning', 'afternoon', 'evening', 'birthday', 'goodluck', 'bet',
  'bring', 'late', 'absent', 'warmup', 'injury', 'afterparty', 'referee', 'keeper',
  'tactics', 'penalty', 'lose', 'win', 'greatmatch',
  'joke', 'quote', 'encourage', 'eat', 'sleep', 'whoami', 'identity',
  'creator', 'best', 'worst', 'loveyou', 'gossip', 'sensitive', 'weather',
]);

function matchBotReply(text, options = {}) {
  const input = normalize(text);
  const websiteUrl = options.websiteUrl || DEFAULT_WEBSITE;
  if (!input) return { matched: true, kind: 'help', reply: helpText({ websiteUrl }) };

  const website = websiteUrl || 'website quản lý lịch hẹn (chưa cấu hình đường dẫn)';
  const ctx = {
    now: options.now || new Date(),
    timeZone: options.timeZone || 'Asia/Ho_Chi_Minh',
    websiteUrl,
    contactInfo: options.contactInfo || '',
    input,
    raw: String(text),
  };
  const rand = typeof options.random === 'function' ? options.random : Math.random;
  ctx.rand = rand;

  // Plain arithmetic ("tính 12*5+3") is checked on the raw text because normalize() drops the operators.
  const sum = calculate(text);
  if (sum !== null) {
    if (!Number.isFinite(sum)) return { matched: true, kind: 'calc', reply: 'Chia cho 0 hả? Máy tính của mình xin thua 😅' };
    return { matched: true, kind: 'calc', reply: `Kết quả: ${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 6 }).format(sum)} 🧮` };
  }

  // Explicit priority: cancellation before appointment and date/time before general greeting.
  const priority = ['sensitive', 'swear', 'loveyou', 'worst', 'callfather', 'gossip', 'best', 'creator', 'cancel', 'schedule', 'tomorrow', 'yesterday', 'time', 'date', 'weekend', 'appointment', 'website', 'contact', 'teams', 'fund', 'attendance', 'venue', 'score', 'weather', 'coin', 'dice', 'random', 'pick', 'morning', 'afternoon', 'evening', 'birthday', 'goodluck', 'bet', 'bring', 'late', 'absent', 'warmup', 'injury', 'afterparty', 'referee', 'keeper', 'tactics', 'penalty', 'lose', 'win', 'greatmatch', 'botinsult', 'whoami', 'vote', 'star', 'help', 'identity', 'joke', 'quote', 'encourage', 'error'];
  const rank = (id) => (priority.indexOf(id) < 0 ? 999 : priority.indexOf(id));
  const ordered = [...rules].sort((a, b) => rank(a.id) - rank(b.id));
  for (const rule of ordered) {
    if (!rule.patterns.some((pattern) => pattern.test(input))) continue;
    const weak = WEAK_RULES.has(rule.id) || ((rule.id === 'hello' || rule.id === 'tomorrow' || rule.id === 'yesterday') && input.split(' ').length > 4);
    if (rule.dynamic) return { matched: true, weak, kind: rule.id, reply: rule.dynamic(ctx) };
    const pick = Math.floor(Math.max(0, Math.min(0.999999, rand())) * rule.replies.length);
    return { matched: true, weak, kind: rule.id, reply: rule.replies[Math.min(rule.replies.length - 1, pick)].replaceAll('{website}', website) };
  }
  const fallback = FALLBACKS;
  return { matched: false, kind: 'fallback', reply: fallback[Math.floor(Math.max(0, Math.min(0.999999, rand())) * fallback.length)] };
}

/** Always returns a reply string: the matched keyword answer, or the generic fallback line. */
function getBotReply(text, options = {}) {
  return matchBotReply(text, options).reply;
}


module.exports = { FALLBACKS, stripBotMention, matchBotReply, getBotReply, helpText, calculate };
