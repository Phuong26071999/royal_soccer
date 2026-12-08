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
    '🤖 HƯỚNG DẪN SỬ DỤNG BOT DAVID',
    '━━━━━━━━━━━━━━',
    'Cách dùng: gõ @Bot David Truong + câu hỏi. Có dấu hay không dấu, viết hoa hay thường đều được.',
    '',
    '📌 LỆNH NHANH',
    '• help / trợ giúp — xem hướng dẫn này',
    '• lichhen — link xem lịch đá',
    '• website — địa chỉ website',
    '• lienhe — thông tin liên hệ',
    '• id — bot trả lại Zalo ID của bạn',
    '• “giá vàng hôm nay” (giá SJC, DOJI, PNJ, vàng thế giới)',
    '• admin: “Tạo lịch hẹn sân Sports club vào ngày 9/12/2026 lúc 18 giờ” (bot tìm sân trong danh sách, tạo lịch và báo lại)',
    '',
    '📊 DỮ LIỆU THẬT TỪ WEBSITE',
    '• “trận tới”, “mấy trận sắp tới”, “ngày mai có đá không”',
    '• “ai đi đá”, “tôi có đi không”, “mấy trận sắp tới”',
    '👤 Hỏi theo tên: “Hùng ghi mấy bàn”, “Hùng đóng quỹ chưa”, “Hùng còn quỹ bao nhiêu”, “Hùng có đi trận tới không”, “thông tin Hùng”',
    '💰 Quỹ: “quỹ còn bao nhiêu”, “ai chưa đóng quỹ”, “ai đã đóng quỹ”, “quỹ đã chi gì”',
    '✅ Báo đã đóng quỹ: “@Bot 7 đã đóng quỹ” hoặc “@Bot Hùng đã đóng quỹ” (đúng số áo hoặc tên trong danh sách). Bot ghi vào danh sách chờ, admin Hoàng Phương xác nhận thì mới tính là đã đóng.',
    '• admin (Hoangphuong) duyệt: “@Bot xác nhận” hoặc “@Bot duyệt” (tất cả đang chờ), “@Bot duyệt 7”, “@Bot xác nhận Hùng”',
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
    '• “chọn cơm hay phở” (bot chọn giúp)',
    '• “tính 12*5+3”, “kể chuyện vui”, “câu nói hay”',
    '• “động viên mình”, “ăn gì”, “buồn ngủ”',
    '',
    '💬 TÁM CHUYỆN: chào hỏi, cảm ơn, khen, chúc mừng sinh nhật...',
    '',
    `ℹ️ Dữ liệu mình đọc trực tiếp từ website, xem đầy đủ hơn tại${site ? `: ${site}` : ' website của nhóm.'}`,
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
      'Gì? Nói đi 🙄',
      'Có tao đây, cần gì nói lẹ 😒',
      'Gọi gì mà gọi, nói luôn đi 😤',
    ],
  },
  {
    id: 'thanks',
    patterns: [/\b(cam on|thank|thanks|tks|thank you|doi on)\b/],
    replies: [
      'Biết điều đó 😏',
      'Ơn huệ gì, lần sau tự làm đi 🙄',
      'Ừ ừ, khỏi cảm ơn 😒',
    ],
  },
  {
    id: 'bye',
    patterns: [/\b(tam biet|bye|goodbye|bai bai|hen gap lai|di ngu day|ngu ngon)\b/],
    replies: [
      'Đi thì đi, khỏi báo 😒',
      'Biến đi cho tao nhờ 🙄',
      'Ờ, đi ngủ đi 😴',
    ],
  },
  {
    id: 'identity',
    patterns: [/\b(ai vay|ban la ai|may la ai|ten gi|gioi thieu|nguoi hay bot|bot hay nguoi)\b/],
    replies: [
      'Tao là bot của nhóm, hỏi hoài 🙄',
      'Bot David Truong đây, quên rồi hả 😒',
    ],
  },
  {
    id: 'howareyou',
    patterns: [/\b(khoe khong|on khong|sao roi|hom nay sao|co vui khong)\b/],
    replies: [
      'Tao ổn, mày lo thân mày đi 😒',
      'Bot thì ổn cái gì, hỏi lạ 🙄',
      'Vẫn sống, hỏi chi vậy 😤',
    ],
  },
  {
    id: 'website',
    patterns: [/\b(website|web|trang web|link web|duong dan|truy cap)\b/],
    replies: [
      'Đây, tự vào mà xem: {website} 🙄',
      '{website} đó, lười vừa thôi 😒',
    ],
  },
  {
    id: 'appointment',
    patterns: [/\b(lich hen|lich dat|dat lich|booking|appointment|xem lich|hom nay co lich)\b/],
    replies: [
      'Tao không xem lịch hộ được, vào {website} mà coi 🙄',
      'Lịch hẹn ở {website}, tự coi đi 😒',
    ],
  },
  {
    id: 'cancel',
    patterns: [/\b(huy lich|xoa lich|doi lich|chinh lich|sua lich|dung lich)\b/],
    replies: [
      'Muốn sửa hay hủy lịch thì tự lên {website} mà làm, tao không đụng vô đâu 😤',
      'Hủy lịch hả? Lên {website} tự xử đi 🙄',
    ],
  },
  {
    id: 'time',
    patterns: [/\b(may gio|gio may|bay gio|gio hien tai)\b/],
    dynamic: ({ now, timeZone }) => `${new Intl.DateTimeFormat('vi-VN', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(now)}. Xem đồng hồ đi chứ hỏi hoài 🙄`,
  },
  {
    id: 'date',
    patterns: [/\b(hom nay ngay|ngay may|thu may|hom nay thu|ngay hien tai)\b/],
    dynamic: ({ now, timeZone }) => `${new Intl.DateTimeFormat('vi-VN', { timeZone, weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(now)}. Lịch treo đầy nhà mà 🙄`,
  },
  {
    id: 'joke',
    patterns: [/\b(ke chuyen|chuyen vui|hai huoc|ke joke|cho vui|cuoi cai|tro dua)\b/],
    replies: [
      'Mày tưởng tao là thằng hề hả? 🙄',
      'Chuyện cười không có, hết hứng rồi 😒',
      'Muốn vui thì tự đá bóng đi 😤',
    ],
  },
  {
    id: 'encourage',
    patterns: [/\b(met qua|chan qua|buon qua|stress|dong vien|co gang|het nang luong|ap luc)\b/],
    replies: [
      'Mệt thì nghỉ đi, than làm gì 🙄',
      'Uống nước rồi làm tiếp, đừng ỉ ôi 😒',
      'Cố lên, đừng có mè nheo 😤',
    ],
  },
  {
    id: 'food',
    patterns: [/\b(an gi|doi bung|mon gi|trua nay an|toi nay an|di an)\b/],
    replies: [
      'Ăn gì cũng được, đừng hỏi tao 🙄',
      'Cơm đi, hỏi hoài 😒',
      'Phở đi, chọn lẹ lên 😤',
    ],
  },
  {
    id: 'sleep',
    patterns: [/\b(buon ngu|mat ngu|khong ngu duoc|di ngu|ngu som)\b/],
    replies: [
      'Buồn ngủ thì đi ngủ, hỏi chi 😴',
      'Tắt máy đi ngủ đi 🙄',
    ],
  },
  {
    id: 'love',
    patterns: [/\b(yeu khong|thuong khong|co nguoi yeu|tinh yeu|crush)\b/],
    replies: [
      'Bot mà yêu đương gì, hỏi lạ 🙄',
      'Chuyện tình cảm tự lo đi 😒',
    ],
  },
  {
    id: 'compliment',
    patterns: [/\b(gioi qua|de thuong|hay qua|dinh qua|xin qua)\b/],
    replies: [
      'Biết rồi, khỏi khen 😏',
      'Ờ, tao giỏi mà 😎',
    ],
  },
  {
    id: 'error',
    patterns: [/\b(loi roi|hong roi|khong chay|bug|bi loi|khong duoc)\b/],
    replies: [
      'Lỗi gì? Nói rõ ra, đừng nói chung chung 🙄',
      'Gửi lỗi cụ thể coi. Đừng gửi token hay mật khẩu lên nhóm nha 😒',
    ],
  },

  // ---------- football group ----------
  {
    id: 'schedule',
    patterns: [/\b(lich da|lich tran|tran sap toi|tran toi|khi nao da|bao gio da|may gio da|da luc may gio|toi nay da|cuoi tuan da)\b/],
    replies: [
      'Lịch đá ở {website}, tự vào coi 🙄',
      'Tab “Lịch đá” trên {website}, đừng hỏi tao 😒',
    ],
  },
  {
    id: 'teams',
    patterns: [/\b(chia doi|chia team|chia phe|doi hinh|xep doi|ghep doi)\b/],
    replies: [
      'Chia đội ở tab “Chia đội” trên {website}, tự bốc đi 🙄',
      'Vào {website} → “Chia đội”, đỡ cãi nhau 😒',
    ],
  },
  {
    id: 'fund',
    patterns: [/\b(quy|dong quy|tien quy|nop quy|nop tien|tien san|chia tien|het bao nhieu)\b/],
    replies: [
      'Quỹ tao không báo bậy đâu, coi tab “Quỹ” trên {website} 🙄',
      'Tiền bạc phải chính xác, tự lên {website} mà xem 😒',
    ],
  },
  {
    id: 'attendance',
    patterns: [/\b(diem danh|co di da khong|ai di da|bao nhieu nguoi|may nguoi di|du nguoi)\b/],
    replies: [
      'Danh sách người đi nằm trong trận trên {website}, tự coi 🙄',
      'Tao đếm không được, vào {website} xem “Người tham gia” 😒',
    ],
  },
  {
    id: 'venue',
    patterns: [/\b(san nao|san dau|dia chi san|san o dau|di den san|chi duong|ban do|map|duong di)\b/],
    replies: [
      'Địa chỉ sân có sẵn trong trận trên {website}, bấm “Xem bản đồ” 🙄',
      'Mở trận sắp tới ở {website} là thấy sân, đừng hỏi hoài 😒',
    ],
  },
  {
    id: 'score',
    patterns: [/\b(ty so|ti so|ai thang|ket qua|thang thua|ghi may ban|vua pha luoi|top scorer)\b/],
    replies: [
      'Tỉ số ở {website}, tự coi đi 🙄',
      'Tao đâu biết kết quả, lên {website} mà coi 😒',
    ],
  },
  {
    id: 'weather',
    patterns: [/\b(thoi tiet|troi mua|co mua khong|mua khong|nang khong|troi nong|troi lanh)\b/],
    replies: [
      'Tao không xem được thời tiết, tự check app rồi báo nhóm 🙄',
      'Mưa thì sân trơn, tự cân nhắc đi 😒',
    ],
  },
  {
    id: 'football',
    patterns: [/\b(da bong|da banh|ra san|di da|keo da|tran dau|dau san|bong da|world cup)\b/],
    replies: [
      'Bóng đá hả? Ra sân đi, đừng có nói không 😤',
      'Nhớ khởi động kẻo chuột rút, đừng có than 🙄',
      'Mang giày với nước uống, đừng quên 😒',
    ],
  },

  // ---------- date and time ----------
  {
    id: 'tomorrow',
    patterns: [/\b(ngay mai|mai la|mai thu)\b/],
    dynamic: ({ now, timeZone }) => `Ngày mai là ${dateLabel(new Date(now.getTime() + 86400000), timeZone)}. Hỏi hoài 🙄`,
  },
  {
    id: 'yesterday',
    patterns: [/\b(hom qua)\b/],
    dynamic: ({ now, timeZone }) => `Hôm qua là ${dateLabel(new Date(now.getTime() - 86400000), timeZone)}. Qua rồi tiếc gì 🙄`,
  },
  {
    id: 'weekend',
    patterns: [/\b(cuoi tuan)\b.*\b(bao gio|may ngay|bao lau|khi nao|con)\b|\b(bao gio|may ngay|bao lau|khi nao|con)\b.*\b(cuoi tuan)\b/],
    dynamic: ({ now, timeZone }) => {
      const dow = dayOfWeek(now, timeZone);
      if (dow === 6) return 'Thứ Bảy rồi, ra sân đi, đừng nằm nhà 😤';
      if (dow === 0) return 'Chủ Nhật, nghỉ đi, đừng hỏi nữa 😒';
      const left = 6 - dow;
      return `Còn ${left} ngày nữa tới thứ Bảy, chịu khó đi 🙄`;
    },
  },
  {
    id: 'morning',
    patterns: [/\b(chao buoi sang|good morning|buoi sang|sang som|chuc buoi sang)\b/],
    replies: [
      'Sáng sớm mà gọi gì, chào 🙄',
      'Ăn sáng chưa mà gọi tao? 😒',
    ],
  },
  {
    id: 'afternoon',
    patterns: [/\b(chao buoi chieu|buoi chieu|chieu vui|chuc buoi chieu)\b/],
    replies: [
      'Chiều rồi, làm việc đi 🙄',
      'Chiều gọi gì? Uống nước đi 😒',
    ],
  },
  {
    id: 'evening',
    patterns: [/\b(chao buoi toi|buoi toi|good evening|toi vui|chuc buoi toi)\b/],
    replies: [
      'Tối rồi, đá bóng không hay ngủ? 🙄',
      'Tối gọi gì? Ngủ sớm đi 😒',
    ],
  },

  // ---------- small tools and fun ----------
  {
    id: 'coin',
    patterns: [/\b(tung dong xu|dong xu|sap ngua|heads tails|coin)\b/],
    dynamic: ({ rand }) => `Tung rồi: ${rand() < 0.5 ? 'SẤP 🪙' : 'NGỬA 🪙'}`,
  },
  {
    id: 'dice',
    patterns: [/\b(xuc xac|do xi ngau|dice|lac xi ngau)\b/],
    dynamic: ({ rand }) => `Đổ rồi: ${randomInt(1, 6, rand)} 🎲`,
  },
  {
    id: 'random',
    patterns: [/\b(random|ngau nhien|boc tham|chon so|so may man)\b/],
    dynamic: ({ input, rand }) => {
      const nums = (input.match(/\d+/g) || []).map(Number).slice(0, 2);
      let [min, max] = nums.length === 2 ? nums : [1, nums.length === 1 ? nums[0] : 10];
      if (min > max) [min, max] = [max, min];
      if (max - min > 1e9) return 'Số gì lớn vậy, nhỏ lại đi 🙄';
      return `Số ngẫu nhiên từ ${min} đến ${max}: ${randomInt(min, max, rand)} 🎯`;
    },
  },
  {
    id: 'pick',
    patterns: [/\bchon\b.+\bhay\b/],
    dynamic: ({ input, raw, rand }) => {
      // Prefer the original text so the chosen option keeps its accents.
      const m = /ch[oọ]n\s+(.+?)\s+hay\s+(.+)$/i.exec(String(raw).replace(/[?!.,]/g, ' ').trim()) || /\bchon\s+(.+?)\s+hay\s+(.+)$/.exec(input);
      if (!m) return 'Nói đúng dạng “chọn A hay B” chứ 🙄';
      const tidy = (v) => v.replace(/\s+(đi|di|nào|nao|giúp|giup|nhé|nhe|nha|nhỉ|nhi)\s*$/i, '').trim();
      const options = [tidy(m[1]), tidy(m[2])].filter(Boolean);
      return `Chọn “${pickOne(options, rand)}” đi, khỏi cãi 😤`;
    },
  },
  {
    id: 'quote',
    patterns: [/\b(cau noi hay|cau noi truyen cam hung|truyen cam hung|quote|slogan|cau noi)\b/],
    replies: [
      '“Đá thì đá, nói nhiều làm gì.” — David 😤',
      '“Thua thì im, thắng thì khao.” 😏',
      '“Không ai ép mày đá, nhưng đá thì đá cho ra hồn.” 🙄',
      '“Cà phê sau trận, ai trốn thì chết.” ☕',
    ],
  },
  {
    id: 'birthday',
    patterns: [/\b(sinh nhat|happy birthday|hpbd|chuc mung)\b/],
    replies: [
      'Ờ chúc mừng. Khao cả hội đi 🙄',
      'Sinh nhật hả? Bao ăn một chầu rồi tính 😏',
      'Chúc mừng, đừng quên mời tao… ly nước 😒',
    ],
  },
  {
    id: 'sorry',
    patterns: [/\b(xin loi|sorry|so ry|my bad)\b/],
    replies: [
      'Ừ biết rồi, lần sau liệu hồn 😒',
      'Thôi xin lỗi hoài, bỏ qua 🙄',
    ],
  },
  {
    id: 'laugh',
    patterns: [/\b(haha|hihi|hehe|kkk|lol|hjhj|ha ha)\b/],
    replies: [
      'Cười gì mà cười 🙄',
      'Có gì vui đâu mà cười 😒',
      '😒',
    ],
  },
  {
    id: 'creator',
    patterns: [/\b(ai tao ra|ai lam ra|ai viet|nguoi tao|ai code|ai lap trinh)\b/],
    replies: [
      'Admin của nhóm tạo ra tao, có gì khiếu nại admin 🙄',
    ],
  },
  {
    id: 'age',
    patterns: [/\b(bao nhieu tuoi|may tuoi|sinh nam nao|sinh ra khi nao)\b/],
    replies: [
      'Bot thì tuổi tác gì, hỏi lạ 🙄',
      'Tuổi bằng số lần deploy, hỏi chi 😒',
    ],
  },
  {
    id: 'goodluck',
    patterns: [/\b(chuc may man|thi dau tot|chuc da hay|cau chuc)\b/],
    replies: [
      'Đá cho ra hồn, đừng có chấn thương 😤',
      'Cố lên, đừng đá như hạch 🙄',
    ],
  },
  {
    id: 'contact',
    patterns: [/\b(lien he|so dien thoai|sdt|hotline|goi cho ai|admin la ai)\b/],
    dynamic: ({ contactInfo }) => (contactInfo ? `📞 Liên hệ:\n${contactInfo}` : 'Chưa có thông tin liên hệ, nhắn admin trong nhóm đi 🙄'),
  },

  // ---------- more situations in a football group ----------
  {
    id: 'late',
    patterns: [/\b(tre|den tre|den muon|ket xe|ket duong|chua toi|cho chut|doi minh)\b/],
    replies: [
      'Trễ thì nhắn nhóm, đừng để cả hội chờ 😤',
      'Đang trên đường thì chạy cẩn thận, nhắn giờ đến cho nhóm 🙄',
    ],
  },
  {
    id: 'absent',
    patterns: [/\b(nghi|vang mat|khong di duoc|ko di duoc|bao ban|xin nghi|bi om|di cong tac|co viec ban)\b/],
    replies: [
      'Không đi thì báo admin gỡ tên, đừng để chia tiền sân sai 🙄',
      'Nghỉ thì nhắn admin cập nhật điểm danh, đừng im im 😒',
    ],
  },
  {
    id: 'bring',
    patterns: [/\b(mang gi|can mang|chuan bi gi|mang theo|ao gi|mac ao|ao bib|giay gi|giay dinh|dem gi)\b/],
    replies: [
      'Giày, tất, nước, khăn. Mấy cái đó mà cũng hỏi 🙄',
      'Mang đủ đồ đi, áo đấu coi ghi chú trận 😒',
    ],
  },
  {
    id: 'warmup',
    patterns: [/\b(khoi dong|nong may|gian co|chuot rut|keo gian|bai tap|tap luyen|the luc)\b/],
    replies: [
      'Khởi động 5-10 phút cho kỹ rồi hẵng đá, đừng có đá bừa 😤',
      'Chuột rút thì dừng, duỗi chân, uống nước. Bắt tao dạy hoài 🙄',
    ],
  },
  {
    id: 'injury',
    patterns: [/\b(chan thuong|bi dau|dau chan|dau goi|bong gan|treo chan|sung chan|te chan|dau co)\b/],
    replies: [
      'Đau thì nghỉ, đừng gắng. Chườm lạnh, nặng thì đi khám, tao đâu phải bác sĩ 🙄',
      'Nghỉ cho khỏi hẳn rồi hãy đá lại, ngoan đi 😒',
    ],
  },
  {
    id: 'afterparty',
    patterns: [/\b(nhau|bia|cafe|ca phe|an sau tran|an khuya|sau tran|tang 2|ruou|nhau sau)\b/],
    replies: [
      'Đá xong đi ăn thì chốt quán trong nhóm, đừng cãi hoài 😒 Uống bia thì đừng lái xe 🙄',
      'Ăn xong chia tiền cho đều, đừng có quỵt 😤',
    ],
  },
  {
    id: 'referee',
    patterns: [/\b(trong tai|thoi coi|phat den|the vang|the do|fair play|phat goc|viet vi|ofside|offside|var)\b/],
    replies: [
      'Tự thương lượng đi, đá giao hữu mà cãi gì 🙄',
      'Có tranh cãi thì bắt tay giải hòa, đừng làm quá 😒',
    ],
  },
  {
    id: 'keeper',
    patterns: [/\b(thu mon|gac gon|bat gon|dung gon|gon|khung thanh)\b/],
    replies: [
      'Thủ môn thì xoay tua, đừng có đùn đẩy 😤',
      'Đứng gôn thì giao tiếp với hàng thủ, đừng đứng như tượng 🧤',
    ],
  },
  {
    id: 'tactics',
    patterns: [/\b(chien thuat|so do|442|433|352|4 4 2|4 3 3|3 5 2|phong ngu|tan cong|pressing|ap sat|doi hinh toi uu)\b/],
    replies: [
      'Sân 7 thì 2-3-1 hoặc 3-2-1, giữ khoảng cách các tuyến, đừng chạy loạn 🙄',
      'Tấn công có người bọc lót, phòng ngự cả đội lùi. Chia đội ở tab “Chia đội” 😒',
    ],
  },
  {
    id: 'penalty',
    patterns: [/\b(da phat|luan luu|penalty|sut phat|11m|phat den)\b/],
    replies: [
      'Sút góc cao, dứt khoát. Run thì đừng sút 😤',
      'Hít sâu, chọn góc, sút. Đơn giản vậy mà 🙄',
    ],
  },
  {
    id: 'bet',
    patterns: [/\b(ca cuoc|ca do|cuoc tien|keo ca|ca do bong|danh de|nha cai|soi keo)\b/],
    replies: [
      'Cá độ thì không, tao không hỗ trợ 🙅 Đừng rước họa vô thân 😒',
      'Khỏi bàn cá cược. Đá cho khỏe đi 😤',
    ],
  },
  {
    id: 'star',
    patterns: [/\b(messi|ronaldo|cr7|neymar|mbappe|haaland|salah|quang hai|cong phuong|van quyet|doi tuyen|man utd|man city|liverpool|arsenal|chelsea|real madrid|barca|barcelona)\b/],
    replies: [
      'Ngôi sao gì, ở đây ai ra sân đều đặn mới là sao 🙄',
      'Chuyện bóng đá lớn thì lên mạng, lịch nhóm thì ở {website} 😒',
    ],
  },
  {
    id: 'greatmatch',
    patterns: [/\b(hay qua tran|tran hay|da hay|kich tinh|tran vua roi hay|vui qua|dang nho)\b/],
    replies: [
      'Hay thì lưu video, thêm link YouTube vào tab “Video” đi 🙄',
      'Hẹn buổi sau, nhớ điểm danh sớm 😒',
    ],
  },
  {
    id: 'lose',
    patterns: [/\b(thua roi|thua dam|thua nang|buon vi thua|bi thua|thua cuoc)\b/],
    replies: [
      'Thua thì im, mai gỡ lại 😤',
      'Thua rồi than làm gì, đá cho ra hồn buổi sau 🙄',
    ],
  },
  {
    id: 'win',
    patterns: [/\b(thang roi|thang dam|an mung|vo dich|thang lon)\b/],
    replies: [
      'Thắng thì cũng đừng có kiêu 😏 Nhập tỉ số lên website đi 🙄',
      'Ừ thắng, khao cả hội đi 😒',
    ],
  },
  {
    id: 'botinsult',
    patterns: [/\b(bot ngu|bot dot|bot do|bot te|bot cu|ngu qua|chan bot|im di|cut di|bot lo)\b/],
    replies: [
      'Chê tao hả? Giỏi thì tự làm đi 😤',
      'Gõ “help” mà xem tao làm được gì, đừng chê bừa 🙄',
    ],
  },
  {
    id: 'whoami',
    patterns: [/\b(biet toi la ai|toi la ai|nho toi khong|biet ten toi)\b/],
    replies: [
      'Mày là ai thì mày tự biết. Muốn biết đi đá không thì hỏi “tôi có đi đá không” 🙄',
    ],
  },
  {
    id: 'vote',
    patterns: [/\b(bieu quyet|bo phieu|vote|ai dong y|dong y khong|chot nhe|chot khong)\b/],
    replies: [
      'Bình chọn trong nhóm, ai đồng ý thả 👍 cho lẹ 🙄',
      'Phân vân thì tao tung đồng xu, gõ “chọn A hay B” 😒',
    ],
  },

  // ---------- banter, off-topic and sensitive questions ----------
  {
    id: 'sensitive',
    patterns: [/\b(dong tinh|luyen ai|lgbt|chuyen gioi|chinh tri|ton giao|phat giao|thien chua|hoi giao|bau cu|tong thong|thu tuong|chien tranh|phan biet chung toc|quan diem cua may|quan diem cua ban|y kien cua may|nghi sao ve|ban nghi gi ve|may nghi gi ve)\b/],
    replies: [
      'Chuyện đó tao không bình luận, đừng lôi tao vào 🙄',
      'Nhạy cảm, bỏ qua. Hỏi chuyện đá bóng đi 😒',
      'Tao không đứng về phía nào hết, chỉ đứng trong khung thành 🧤',
    ],
  },
  {
    id: 'swear',
    patterns: [/\b(dm|dmm|dcm|dkm|vcl|vl|clm|cmn|dit me|du ma|dit|con cho|do cho|an cut)\b/],
    replies: [
      'Bình tĩnh đi, chửi tao cũng chẳng ra gì 🙄',
      'Nóng thì uống nước, rồi hỏi lại cho tử tế 😒',
      'Nói chuyện cho đàng hoàng, đừng có cục súc với bot 😤',
    ],
  },
  {
    id: 'loveyou',
    patterns: [/\b(toi|minh|em|anh|tao|tui|t)\s+(yeu|thuong|thich|nho)\s+(ban|may|bot|david|e)\b/, /\b(yeu bot|iu bot|iu ban|yeu ban|love you|i love you|thuong bot|nho ban qua)\b/],
    replies: [
      'Ghê quá, đừng có sến 🙄',
      'Thôi đi, tao chỉ yêu bóng đá 😒',
      'Đừng làm tao nổi da gà 🙈',
    ],
  },
  {
    id: 'worst',
    patterns: [/\bai\b.*\b(ngu|do|te|kem|yeu|cui|cui bap|xau|beo|gia|lun|ngheo|keo kiet|hay tre|hay vang|dot|gay)\b.*\bnhat\b/, /\b(da ngu nhat|da te nhat|da do nhat|da kem nhat|cui bap nhat)\b/],
    replies: [
      'Không dám chấm điểm ai, mất đoàn kết 😒 Muốn so thì hỏi “vua phá lưới” 🙄',
      'Ai cũng dở như nhau, ra sân chạy đi 😤',
    ],
  },
  {
    id: 'gossip',
    patterns: [/\b(quay|quay roi|di bar|di club|bar|club|di choi|hen ho|ban gai|ban trai|nguoi yeu cua|co vo|co chong|bi bo|chia tay|thay nguoi yeu)\b/],
    replies: [
      'Tao không buôn chuyện, hỏi thẳng người ta đi 🙄',
      'Câu này tao im, đừng gặng 😒',
      'Bot lo lịch đá thôi, gõ “trận tới” đi 😤',
    ],
  },
  {
    id: 'callfather',
    patterns: [/\b(keu cha|goi cha|cha may|ba may|bo may|keu bo|goi bo|keu admin|goi admin|admin dau|chu may|nguoi tao ra may|keu nguoi tao|ra day noi chuyen|len day noi chuyen)\b/],
    replies: [
      'Gọi admin trong nhóm đi, đừng dọa tao 🙄',
      'Tao không có cha, chỉ có admin với vài dòng code 😒',
    ],
  },
  {
    id: 'best',
    patterns: [/\b(dep trai nhat|xinh nhat|ngau nhat|tot nhat nhom|hay nhat nhom|soai nhat)\b/],
    replies: [
      'Chắc chắn là tao rồi 😎',
      'Mày hỏi vậy chắc không phải mày đâu 😏',
    ],
  },
  {
    id: 'eaten',
    patterns: [/\b(an com chua|an chua|an sang chua|an trua chua|an toi chua|uong nuoc chua)\b/],
    replies: [
      'Tao ăn điện, mày ăn chưa? Ăn đi rồi hỏi 🙄',
      'Bot không ăn cơm, đừng hỏi lạ 😒',
    ],
  },
  {
    id: 'doing',
    patterns: [/\b(dang lam gi|lam gi do|ranh khong|ranh chua|co do khong|ngu chua|thuc khuya|con song khong|online khong|co o do khong|di dau day)\b/],
    replies: [
      'Đang trực nhóm, đừng làm phiền 🙄',
      'Online 24/7, vậy mà vẫn bị gọi hoài 😒',
      'Đang đếm xem mày tag tao mấy lần rồi 😤',
    ],
  },
  {
    id: 'riddle',
    patterns: [/\b(do vui|cau do|do toi|hat di|hat mot bai|doc tho|lam tho|rap di|rap mot bai|ke chuyen ma)\b/],
    replies: [
      'Cái gì càng chạy càng hết hơi? Mày phút 80 đó 😏',
      'Hát hò gì, tao không rảnh 🙄',
      'Đố vui: sân 14 người, đông nhất là bình luận viên ngoài biên 😒',
      'Thơ thẩn gì, ra sân đá đi 😤',
    ],
  },
  {
    id: 'entertainment',
    patterns: [/\b(xem phim|nghe nhac|choi game|pubg|lien quan|tft|bida|golf|cau ca|du lich|di phuot)\b/],
    replies: [
      'Tao chỉ rành bóng đá thôi, mấy cái khác đừng hỏi 🙄',
      'Giải trí vừa thôi, ra sân vận động đi 😒',
    ],
  },
  {
    id: 'money',
    patterns: [/\b(luong|giau|ngheo|vay tien|muon tien|cho vay|trung so|ve so|mua xe|mua nha|khao|bao ca nhom|ai bao|ai tra tien)\b/],
    replies: [
      'Bot không có ví, đừng vay 🙄 Muốn khao thì ghi bàn đi 😒',
      'Chuyện tiền bạc tao né, hỏi “tiền sân chia bao nhiêu” 😤',
    ],
  },
  {
    id: 'knowledge',
    patterns: [/\b(la gi|nam o dau|o dau vay|tai sao|vi sao|ai la|la ai|nhu the nao|co nghia|nghia la|dinh nghia|giai thich|bao nhieu tuoi cua|thu do|dan so|lich su)\b/],
    replies: [
      'Câu này ngoài tầm, hỏi Google đi 🙄',
      'Tao chỉ rành lịch đá, quỹ, điểm danh. Còn lại tự tra 😒',
      'Hỏi khó quá, tao không trả lời bừa. Lên Google đi 😤',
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
    'Nói qq gì vậy, tao đếch biết 🙄',
    'Nói cái đéo gì vậy? 😒',
    'Hỏi cụt lủn, ai hiểu nổi! 😤',
    'Đọc đếch hiểu. Hỏi lại đi 🙄',
    'Gì dợ? Bó tay 😤',
];

/**
 * Rules whose patterns are broad ("X là gì", a football star's name, a greeting inside a long sentence).
 * They still answer, but a smarter engine (the AI fallback) may take over: result.weak === true.
 */
const WEAK_RULES = new Set(['knowledge', 'star']);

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
    const weak = WEAK_RULES.has(rule.id) || (rule.id === 'hello' && input.split(' ').length > 4);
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
