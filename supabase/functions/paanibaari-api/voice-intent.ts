export type Intent = "start" | "release" | "received" | "not_received" | "flowing" | "stopped" | "status" | "history" | "yes" | "no" | "unknown";
export type Locale = "en" | "hi" | "mr";

export function identify(spoken: string): Intent {
  const text = spoken.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/g, " ").trim();
  if (/^(yes|yes please|confirm|haan|han|ho|हाँ|हां|जी हाँ|हो|होय|बरोबर)$/.test(text)) return "yes";
  if (/^(no|cancel|nahin?|नहीं|नही|नाही|रद्द)$/.test(text)) return "no";
  if (/previous|history|पिछल|इतिहास|मागील|मागची/.test(text)) return "history";
  if (/\b(?:when|status|kab|kadhi|kevha)\b|next turn|whose turn|कधी|केव्हा|कब|स्थिति|कोणाची|किसकी|पुढची पाळी|अगली बारी/.test(text) ||
      /^(?:has|did|is) (?:the |my )?water\b|(?:पाणी|पानी).*(?:आले का|आलं का|आया क्या|पहुँचा क्या)/.test(text)) return "status";
  if (/not sure|don t know|do not know|maybe|might|whether|पता नहीं|माहित नाही|शायद|कदाचित/.test(text)) return "unknown";
  const negative = /\b(?:not|no|never|nahi|nahin|nako)\b|\b(?:hasn|haven|didn|wasn|weren|isn|aren) t\b|नहीं|नही|नाही|नको/.test(text);
  if (/\b(?:flowing|flow|stopped)\b|बह रहा|बहाव|वाहत|थांबल/.test(text)) return negative || /stopped|थांबल/.test(text) ? "stopped" : "flowing";
  if (!negative && /released|finished|done|पाणी झाल|पाणी सोडल|पानी हो गया|छोड़|छोड|पूर्ण झाल|paani ho gaya|pani ho gaya|pa(?:a)?ni (?:zala|jhala|sodla)|chhod diya/.test(text)) return "release";
  if (/arriv|reach|receiv|पहुँच|पहुंच|पोहोच|आया|आ गया|आ गय|मिल गया|मिला|आले|आलं|आलंय|मिळाल|\b(?:aaya|aya|aa gaya|aala|aale|ala|aalay|mila|mil gaya|milala|milale)\b/.test(text)) return negative ? "not_received" : "received";
  if (!negative && /start|शुरू|सुरू|\b(?:shuru|suru)\b/.test(text)) return "start";
  return "unknown";
}

export const prompts = {
  en: {
    start: "Start your scheduled turn?",
    release: "Confirm that you released water for {name}?",
    received: "Confirm that water reached your field?",
    not_received: "Confirm that water has not reached your field?",
    flowing: "Confirm that water is still flowing?",
    stopped: "Confirm that water is no longer flowing?",
    saved: "Your report is saved.",
    cancelled: "Cancelled.",
    unclear: "I did not understand. Ask for your turn or report whether water arrived.",
    noTarget: "There is no matching turn or handover.",
    call: "Welcome to PaaniBaari. Speak your request, or press 1 for your turn, 2 for history, 3 to start, 4 to report a release, 5 if water arrived, or 6 if it did not arrive.",
    incoming: "Your neighbor reported releasing water. Did it reach your field? Press 1 for yes or 2 for no.",
    flow: "Your neighbor has not received water. Is it still flowing? Press 1 for yes or 2 for no.",
    confirm: "Say yes to save or no to cancel. On the keypad, press 1 to save or 2 to cancel.",
    callback: "If this number is registered, PaaniBaari will call you back.",
    status: "Your next scheduled turn is {time}.",
    latest: "The last handover is {state}.",
  },
  hi: {
    start: "क्या आप अपनी तय सिंचाई की बारी शुरू करना चाहते हैं?",
    release: "क्या आप पुष्टि करते हैं कि आपने {name} के लिए पानी छोड़ा?",
    received: "क्या आप पुष्टि करते हैं कि आपके खेत तक पानी पहुँच गया?",
    not_received: "क्या आप पुष्टि करते हैं कि आपके खेत तक पानी नहीं पहुँचा?",
    flowing: "क्या आप पुष्टि करते हैं कि पानी अब भी बह रहा है?",
    stopped: "क्या आप पुष्टि करते हैं कि पानी अब नहीं बह रहा?",
    saved: "आपकी सूचना दर्ज हो गई।",
    cancelled: "रद्द कर दिया गया।",
    unclear: "मैं समझ नहीं पाया। अपनी बारी पूछें या बताएं कि पानी पहुँचा या नहीं।",
    noTarget: "इसके लिए कोई बारी या हस्तांतरण नहीं मिला।",
    call: "पानीबारी में स्वागत है। अपना अनुरोध बोलें। बारी के लिए 1, इतिहास के लिए 2, शुरू करने के लिए 3, पानी छोड़ने के लिए 4, पानी मिला तो 5 और नहीं मिला तो 6 दबाएँ।",
    incoming: "पिछले किसान ने पानी छोड़ने की सूचना दी है। क्या पानी पहुँचा? हाँ के लिए 1 और नहीं के लिए 2 दबाएँ।",
    flow: "अगले किसान तक पानी नहीं पहुँचा। क्या पानी अब भी बह रहा है? हाँ के लिए 1 और नहीं के लिए 2 दबाएँ।",
    confirm: "दर्ज करने के लिए हाँ कहें या 1 दबाएँ। रद्द करने के लिए नहीं कहें या 2 दबाएँ।",
    callback: "अगर यह नंबर पंजीकृत है, तो पानीबारी आपको वापस कॉल करेगा।",
    status: "आपकी अगली तय बारी {time} है।",
    latest: "पिछले हस्तांतरण की स्थिति {state} है।",
  },
  mr: {
    start: "तुमची ठरलेली पाळी सुरू करायची आहे का?",
    release: "तुम्ही {name} यांच्यासाठी पाणी सोडल्याची पुष्टी करता का?",
    received: "पाणी तुमच्या शेतापर्यंत पोहोचले याची पुष्टी करता का?",
    not_received: "पाणी तुमच्या शेतापर्यंत पोहोचले नाही याची पुष्टी करता का?",
    flowing: "पाणी अजून वाहत असल्याची पुष्टी करता का?",
    stopped: "पाणी वाहणे थांबले याची पुष्टी करता का?",
    saved: "तुमची माहिती नोंदवली.",
    cancelled: "रद्द केले.",
    unclear: "मला समजले नाही. तुमची पाळी विचारा किंवा पाणी पोहोचले का ते सांगा.",
    noTarget: "यासाठी पाळी किंवा पाणी हस्तांतरण सापडले नाही.",
    call: "पाणीबारीमध्ये स्वागत आहे. तुमची विनंती सांगा. पाळीसाठी 1, इतिहासासाठी 2, पाळी सुरू करण्यासाठी 3, पाणी सोडल्यासाठी 4, पाणी आले असेल तर 5 आणि आले नसेल तर 6 दाबा.",
    incoming: "मागच्या शेतकऱ्याने पाणी सोडल्याची माहिती दिली. पाणी पोहोचले का? हो साठी 1, नाही साठी 2 दाबा.",
    flow: "पुढच्या शेतकऱ्याला अजून पाणी मिळाले नाही. पाणी अजून वाहत आहे का? हो साठी 1, नाही साठी 2 दाबा.",
    confirm: "नोंद करण्यासाठी हो म्हणा किंवा 1 दाबा. रद्द करण्यासाठी नाही म्हणा किंवा 2 दाबा.",
    callback: "हा क्रमांक नोंदणीकृत असेल तर पाणीबारी तुम्हाला परत फोन करेल.",
    status: "तुमची पुढची ठरलेली पाळी {time} आहे.",
    latest: "मागच्या हस्तांतरणाची स्थिती {state} आहे.",
  },
};

const states: Record<string, Record<Locale, string>> = {
  HANDOVER_PENDING: { en: "release reported, receipt pending", hi: "पानी छोड़ा गया, प्राप्ति बाकी", mr: "पाणी सोडले, पोहोचल्याची पुष्टी बाकी" },
  RECEIVED_CONFIRMED: { en: "receipt confirmed", hi: "पानी मिलने की पुष्टि", mr: "पाणी मिळाल्याची पुष्टी" },
  NOT_RECEIVED: { en: "water not received", hi: "पानी नहीं पहुँचा", mr: "पाणी पोहोचले नाही" },
  DELAYED: { en: "delayed and escalated", hi: "देरी की सूचना समन्वयक को दी गई", mr: "विलंबाची माहिती समन्वयकाला दिली" },
  BLOCKED: { en: "reported blocked", hi: "रुकावट की सूचना", mr: "अडथळ्याची नोंद" },
  DISPUTED: { en: "disputed", hi: "विवादित", mr: "वाद नोंदवला" },
};
export const stateLabel = (status: string, locale: Locale) => states[status]?.[locale] ?? status;
