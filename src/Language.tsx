import React from 'react';

export type Language = 'hi' | 'en';

const translations: Record<string, string> = {
  'स्मार्ट नगर निगम AI समाधान प्रणाली': 'Smart Municipal AI Solutions',
  'मौसम-संचालित प्राथमिकता स्कोरिंग': 'Locally selected weather-risk prioritization',
  'नागरिक निजता सुरक्षा (Zero-Leakage)': 'Citizen privacy protection (Zero-Leakage)',
  'नागरिक पोर्टल': 'Citizen Portal',
  'विभागीय डैशबोर्ड': 'Department Dashboard',
  'नगर निगम मुख्यालय': 'Municipal Headquarters',
  'सिस्टम प्रशासक': 'System Administrator',
  'AI-संचालित नागरिक समस्या निवारण एवं प्राथमिकता तंत्र': 'AI-powered civic issue resolution and prioritization',
  'लॉगआउट': 'Log out',
  'नई शिकायत दर्ज करें (New Complaint)': 'File a new complaint',
  'मेरी शिकायतें (My Complaints)': 'My complaints',
  'समस्या की फोटो लें या अपलोड करें': 'Take or upload a photo of the issue',
  'कैमरा से फोटो खींचें। ब्राउज़र स्वतः फोटो की स्पष्टता जाँचेगा।': 'Take a photo with your camera. Your browser will check its clarity automatically.',
  'फोटो की स्थानीय जाँच होगी; स्पष्टता ब्राउज़र में जाँची जाएगी।': 'The photo is checked locally; the browser checks image clarity.',
  'स्थानीय मॉडल उपलब्ध होने पर फोटो का वर्गीकरण करेगा। विवरण से नियम-आधारित सुझाव भी मिलेगा।': 'A local model classifies the photo when available. The description also gets a rules-based suggestion.',
  'स्थानीय फोटो वर्गीकरण': 'Local photo classification',
  'फोटो का स्थानीय वर्गीकरण चल रहा है...': 'Classifying the photo locally...',
  'फोटो से पहचानी गई समस्या:': 'Problem detected from photo:',
  'संभावित समस्या (कम भरोसा):': 'Possible problem (low confidence):',
  'स्पष्ट नहीं': 'Unclear',
  'कृपया नीचे विभाग स्वयं चुनें।': 'Please select the department below.',
  'विभाग मैन्युअली चुना गया; कृपया जाँचें।': 'Department selected manually; please review it.',
  'स्थानीय इमेज मॉडल उपलब्ध नहीं है। कृपया नीचे विभाग स्वयं चुनें।': 'The local image model is unavailable. Please select the department below.',
  'मॉडल फोटो पढ़ नहीं पाया। कृपया दूसरी फोटो चुनें और विभाग स्वयं जाँचें।': 'The model could not read the photo. Choose another photo and select the department manually.',
  'मॉडल भरोसेमंद परिणाम नहीं दे पाया। कृपया विभाग चुनें या पुष्टि करें।': 'The model could not make a reliable prediction. Select or confirm the department.',
  'मौजूदा विभाग की मैन्युअल पुष्टि करें': 'Confirm the current department manually',
  'कृपया पहले विभाग मैन्युअल रूप से चुनें या पुष्टि करें।': 'Please select or confirm the department manually first.',
  'विवरण वर्गीकरण भरोसा:': 'Description classification confidence:',
  'कचरा (Garbage)': 'Garbage',
  'जल निकासी (Drainage)': 'Drainage',
  'स्ट्रीटलाइट / बिजली (Streetlight / Electrical)': 'Streetlight / electrical',
  'फोटो चुनें या यहाँ खींचें': 'Choose a photo or drag it here',
  'अधिकतम 4 MB': 'up to 4 MB',
  'या त्वरित परीक्षण हेतु नमूना फोटो चुनें:': 'Or choose a sample photo for a quick test:',
  'या त्वरित परीक्षण हेतु नमूना Photo चुनें:': 'Or choose a sample photo for a quick test:',
  'सड़क गड्ढा (Pothole)': 'Road pothole',
  'कचरा ढेर (Garbage)': 'Garbage pile',
  'लटकता बिजली तार (Electric Wire)': 'Hanging electrical wire',
  'ओवरफ्लो नाला (Sewer Overflow)': 'Overflowing drain',
  'स्थानीय समस्या विश्लेषण एवं प्रारूप': 'Local issue analysis and draft',
  'समस्या का विवरण (स्थानीय नियम-आधारित सुझाव के लिए)': 'Issue details (for the local rules-based suggestion)',
  'बोलकर लिखें': 'Speak to fill',
  'बंद करें': 'Stop dictation',
  'तकनीकी कारण:': 'Technical reason:',
  'आवाज़ से लिखें': 'Use voice input',
  'आवाज़ से लिखना बंद करें': 'Stop voice input',
  'इस ब्राउज़र में आवाज़ से लिखने की सुविधा उपलब्ध नहीं है।': 'Voice input is not available in this browser.',
  'माइक की अनुमति दें, फिर दोबारा कोशिश करें।': 'Allow microphone access, then try again.',
  'आवाज़ समझने में समस्या हुई। कृपया दोबारा कोशिश करें।': 'Could not recognize speech. Please try again.',
  'माइक शुरू नहीं हो सका। कृपया दोबारा कोशिश करें।': 'Could not start the microphone. Please try again.',
  'जैसे: सड़क पर गहरा गड्ढा, बिजली का खुला तार, नाले में जलभराव या कचरे का ढेर': 'For example: a deep road pothole, exposed electrical wire, flooded drain, or a pile of garbage',
  'स्थानीय नियम दिए गए विवरण को देखते हैं; फोटो की वस्तु पहचान नहीं करते। सुझाव भेजने से पहले जाँचें।': 'Local rules use the description provided; they do not recognize objects in the photo. Review the suggestion before filing.',
  'विवरण के आधार पर स्थानीय नियम समस्या का वर्गीकरण कर रहे हैं...': 'Local rules are classifying the issue from its description...',
  'स्थानीय नियम-आधारित सुझाव': 'Local rules-based suggestion',
  'विवरण के आधार पर सुझाव मिलेगा; चाहें तो स्वयं लिखें': 'A suggestion will be based on the description; you can also enter your own',
  'सुझाव का कारण (Reason):': 'Reason for suggestion:',
  'स्थानीय नियमों का अनुमान: 2 दिन': 'Local rules estimate: 2 days',
  'स्थानीय नियमों का अनुमान': 'Local rules estimate',
  'स्थानीय अनुमान, विभागीय समय-सीमा नहीं': 'Local estimate, not a department commitment',
  'श्रेणी स्पष्ट नहीं हुई। कृपया विभाग स्वयं चुनें और शिकायत जाँचें।': 'The category is unclear. Please select a department and review the complaint.',
  'गंभीरता सुधारें (Manual correction)': 'Correct severity (manual correction)',
  'कम (Low)': 'Low',
  'मध्यम (Medium)': 'Medium',
  'उच्च (High)': 'High',
  'गंभीर (Critical)': 'Critical',
  'हिंदी में शिकायत का विवरण': 'Hindi complaint description',
  'शिकायत का विवरण स्थानीय नियमों से तैयार होगा...': 'The complaint description will be generated from local rules...',
  'सुझाई गई विभागीय कार्रवाई:': 'Suggested department action:',
  'सड़क एवं लोक निर्माण विभाग (PWD)': 'Roads and Public Works Department (PWD)',
  'स्वच्छता एवं ठोस अपशिष्ट विभाग': 'Sanitation and Solid Waste Department',
  'जल निकासी एवं जल संस्थान विभाग': 'Drainage and Water Department',
  'विद्युत एवं मार्ग प्रकाश विभाग': 'Electricity and Street Lighting Department',
  'विभाग की पुष्टि आवश्यक': 'Department confirmation required',
  '⚠️ यह केवल अनुमान है, विभागीय समय-सीमा नहीं': '⚠️ This is only an estimate, not a department commitment',
  'स्थानीय नियमों से तैयार प्रारूप (संपादनीय)': 'Draft prepared by local rules (editable)',
  'समस्या के विवरण के आधार पर स्थानीय नियम प्रारूप तैयार करेंगे...': 'Local rules will prepare a draft based on the issue description...',
  'स्थानीय नियमों का अनुमान:': 'Local rules estimate:',
  'समस्या का शीर्षक (Problem Title)': 'Issue title',
  'संबंधित विभाग (Assigned Department)': 'Assigned department',
  'संबंधित Department (Assigned Department)': 'Assigned department',
  'सड़क एवं PWD (Roads & Potholes)': 'Roads & PWD (Roads and potholes)',
  'सफाई एवं कचरा प्रबंधन (Sanitation)': 'Sanitation and waste management',
  'विद्युत एवं स्ट्रीटलाइट (Electricity)': 'Electricity and street lighting',
  'जल संस्थान एवं नाला (Water & Drainage)': 'Water and drainage',
  'जल संLocation एवं नाला (Water & Drainage)': 'Water and drainage',
  'गंभीरता एवं प्राथमिकता स्तर (Severity)': 'Severity and priority level',
  'गंभीरता एवं Priority स्तर (Severity)': 'Severity and priority level',
  'सामान्य (Low)': 'Low',
  'स्थान / वार्ड / लैंडमार्क (Location)': 'Location / ward / landmark',
  'Location / Ward / लैंडमार्क (Location)': 'Location / ward / landmark',
  'स्थानीय मौसम जोखिम चुनें': 'Select local weather risk',
  'स्थानीय मौसम जोखिम': 'Local weather risk',
  'मौसम जोखिम (मैन्युअल चयन)': 'Weather risk (manually selected)',
  'मैन्युअल चयन': 'Manually selected',
  'सिम्युलेटेड नमूना': 'Simulated sample',
  'सामान्य मौसम': 'Normal weather',
  'हल्की वर्षा': 'Light rainfall',
  'भारी वर्षा': 'Heavy rainfall',
  'भारी वर्षा जोखिम': 'Heavy rainfall risk',
  'बाढ़ जोखिम': 'Flood risk',
  'यह जोखिम नागरिक द्वारा मैन्युअल रूप से चुना गया है; यह लाइव मौसम पूर्वानुमान नहीं है।': 'This risk is manually selected by the citizen; it is not a live weather forecast.',
  'प्राथमिकता स्कोर में मौसम प्रभाव:': 'Weather contribution to priority score:',
  'मौसम प्रभाव:': 'Weather impact:',
  'प्राथमिकता कारक:': 'Priority factors:',
  'समान शिकायतें:': 'Similar complaints:',
  'लंबित अवधि:': 'Pending duration:',
  'सार्वजनिक सुरक्षा:': 'Public safety:',
  'यह नक्शा शिकायत क्लस्टर और मैन्युअल / सिम्युलेटेड मौसम जोखिम दिखाता है; यह लाइव मौसम पूर्वानुमान नहीं है।': 'This map shows complaint clusters and manual/simulated weather risks; it is not a live forecast.',
  'स्कोर:': 'Score:',
  'हजरतगंज मेन रोड, पिलर सं. 44, वार्ड 12': 'Hazratganj Main Road, Pillar 44, Ward 12',
  'हिंदी में तैयार Complaint पत्र (Hindi Draft)': 'Complaint letter draft',
  'AI Photo विश्लेषण के पश्चात औपचारिक Complaint पत्र तैयार करेगा...': 'Local rules will prepare a formal complaint draft from the issue description...',
  'Complaint दर्ज करें (Submit Complaint)': 'Submit complaint',
  'GPS निर्देशांक:': 'GPS coordinates:',
  'वार्ड 12 - हजरतगंज': 'Ward 12 - Hazratganj',
  'सेवा में, अधिशासी अभियंता': 'To the Executive Engineer',
  'दर्ज (लंबित)': 'Submitted (Pending)',
  'काम चालू': 'In progress',
  'हो गया (समाधान)': 'Resolved',
  'सभी': 'All',
  'स्थिति:': 'Status:',
  'विभागीय कार्यभार': 'Department workload',
  'प्राथमिकता स्कोर व आगामी मौसम जोखिम के आधार पर शिकायतों का निस्तारण करें।': 'Resolve complaints based on priority scores and locally selected weather risk.',
  'तुरंत (Critical)': 'Urgent (Critical)',
  'लंबित (Pending)': 'Pending',
  'निस्तारित (Resolved)': 'Resolved',
  'कुल शिकायतें': 'Total complaints',
  'तुरंत/अति-गंभीर': 'Urgent / Critical',
  'समाधान दर': 'Resolution rate',
  'विलंबित अलर्ट (Late SLA Breaches)': 'Overdue alerts (SLA breaches)',
  'विभागीय लंबित विश्लेषण (Department Pending)': 'Department pending analysis',
  'हॉटस्पॉट मानचित्र (Hotspot GIS Map)': 'Hotspot GIS map',
  'कुल दर्ज मामले': 'Total cases filed',
  'सक्रिय नागरिक खाते': 'Active citizen accounts',
  'विभागीय ऑपरेटर': 'Department operators',
  'ट्रैकिंग ID': 'Tracking ID',
  'समस्या एवं विभाग': 'Issue and department',
  'प्राथमिकता / स्कोर': 'Priority / Score',
  'विभाग समय (ETA)': 'Department ETA',
  'वर्तमान स्थिति': 'Current status',
  'नाम, ट्रैकिंग ID या शीर्षक से खोजें...': 'Search by name, tracking ID, or title...',
  'निजता सुरक्षा नीति': 'Privacy policy',
  'विभागीय प्रदर्शन': 'Department performance',
  'अपडेट करें': 'Refresh',
  'खोजें': 'Search',
  'लंबित': 'Pending',
  'प्राथमिकता': 'Priority',
  'दिन': 'days',
  'घंटे': 'hours',
  'आज': 'Today',
  'वार्ड': 'Ward',
  'विभाग': 'Department',
  'समाधान': 'Resolution',
  'शिकायत': 'Complaint',
  'फोटो': 'Photo',
  'स्थान': 'Location',
  'नाम': 'Name',
  'पासवर्ड': 'Password',
  'सुरक्षा': 'Security',
  'नागरिक': 'Citizen',
};

const orderedTranslations = Object.entries(translations).sort(
  ([left], [right]) => right.length - left.length
);

function translateText(value: string): string {
  let translated = value;
  for (const [source, target] of orderedTranslations) {
    const escapedSource = source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matcher = new RegExp(`(^|[^\\p{L}\\p{N}])${escapedSource}(?=$|[^\\p{L}\\p{N}])`, 'gu');
    translated = translated.replace(matcher, (_match, prefix: string) => `${prefix}${target}`);
  }
  return translated;
}

function translateNode(node: React.ReactNode): React.ReactNode {
  if (typeof node === 'string') return translateText(node);
  if (Array.isArray(node)) return node.map(translateNode);
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return node;

  const props: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node.props)) {
    props[key] =
      typeof value === 'string' && ['placeholder', 'title', 'aria-label'].includes(key)
        ? translateText(value)
        : key === 'children'
          ? translateNode(value)
          : value;
  }

  return React.cloneElement(node, props);
}

export const TranslationBoundary: React.FC<{
  language: Language;
  children: React.ReactNode;
}> = ({ language, children }) => (
  <>
    {language === 'en' ? translateNode(children) : children}
  </>
);
