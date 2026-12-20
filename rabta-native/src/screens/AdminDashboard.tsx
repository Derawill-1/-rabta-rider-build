import React, { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text as RNText, TextInput as RNTextInput, View, type AlertButton, type AlertOptions } from 'react-native';
import { supabase } from '../lib/supabase';
import { CASE_STATUSES, canCreateReplacement, money, validateCaseUpdate, type CancelledRow } from '../lib/cancelledOrders';
import { AccountPreferences, getCurrentLanguage, useRabtaPreferences } from '../lib/preferences';
import { formatDateTime } from '../lib/format';
import { RABTA_COLORS } from '../lib/designTokens';
import { createArabicMatcher } from '../lib/arabicMatch';

type Metric = { metric_key: string; metric_value: number | string };
type Row = Record<string, unknown>;
type Section = 'overview' | 'operations' | 'support' | 'finance' | 'people' | 'compliance' | 'automation' | 'settings' | 'staff' | 'audit' | 'reset' | 'account' | 'api';
type ResetPreview = {
  owner_login_preserved?: number; other_auth_identities_to_delete?: number;
  vendor_profiles?: number; rider_profiles?: number; delivery_orders?: number; delivery_batches?: number; rider_tasks?: number; rider_delivery_change_requests?: number; rider_location_exceptions?: number; rider_return_requests?: number;
  vendor_wallets?: number; vendor_wallet_transactions?: number; vendor_payments?: number; rider_earnings?: number; rider_payouts?: number;
  rider_private_documents?: number; api_accounts?: number; api_credentials?: number; api_ledger?: number; api_topups?: number; api_webhooks?: number;
  audit_history?: number; audit_history_preserved?: number; automation_history?: number; compliance_incidents?: number; support_cases?: number; vendor_status_requests?: number;
  admin_staff_to_remove?: number; active_owner_staff_preserved?: number;
};
type ResetResult = {success?:boolean;auth_users_removed?:number;private_documents_removed?:number;database?:Record<string,unknown>};

const NATIVE_AR:Record<string,string>={
  'Search RBT-… or vendor reference':'ابحث برقم RBT أو رقم التاجر','Bulk':'مجمّع',
  "Overview": "نظرة عامة",
  "Operations": "العمليات",
  "Customer care": "خدمة العملاء",
  "Finance": "المالية",
  "Riders & vendors": "السائقون والمتاجر",
  "Compliance": "الامتثال",
  "Automation": "الأتمتة",
  "Settings": "الإعدادات",
  "Staff & permissions": "الموظفون والصلاحيات",
  "Audit history": "سجل التدقيق",
  "Audit history to remove": "سجل التدقيق المطلوب حذفه",
  "Audit history preserved": "سجل التدقيق المحفوظ",
  "Test reset": "إعادة ضبط الاختبار",
  "Account": "الحساب",
  "Vendor API": "API المتاجر",
  "Platform overview": "نظرة عامة على المنصة",
  "Delivery operations": "عمليات التوصيل",
  "Riders and vendors": "السائقون والمتاجر",
  "Compliance and safety": "الامتثال والسلامة",
  "Automation Centre": "مركز الأتمتة",
  "System settings": "إعدادات النظام",
  "Rider live location & activity": "الموقع المباشر ونشاط السائق",
  "Latest consent-based Rider location and Google Activity Recognition status. Location updates are visible while tracking is enabled.": "أحدث موقع شاركه السائق بموافقته وحالة التعرّف على النشاط من Google. تظهر تحديثات الموقع عند تفعيل التتبع.",
  "No Rider tracking reports have been received yet.": "لم تصل تقارير تتبع من السائقين بعد.",
  "Tracking enabled": "التتبع مفعّل",
  "Tracking disabled": "التتبع متوقف",
  "Last update:": "آخر تحديث:",
  "Location:": "الموقع:",
  "Activity:": "النشاط:",
  "Active task:": "المهمة الحالية:",
  "Tracking paused": "التتبع متوقف مؤقتاً",
  "GPS status": "حالة GPS",
  "GPS status:": "حالة GPS:",
  "Last GPS fix age:": "عمر آخر تحديد GPS:",
  "GPS is current": "GPS محدث",
  "GPS update delayed (5–15 minutes)": "تحديث GPS متأخر (5–15 دقيقة)",
  "GPS update stale (over 15 minutes)": "تحديث GPS قديم (أكثر من 15 دقيقة)",
  "Waiting for first GPS fix": "بانتظار أول تحديد للموقع",
  "Tracking is disabled": "التتبع متوقف",
  "Last GPS fix age": "عمر آخر تحديد GPS",
  "minutes": "دقيقة",
  "Activity status is separate from GPS freshness; do not infer movement from an old fix.": "حالة النشاط منفصلة عن حداثة GPS؛ لا تستنتج الحركة من تحديد قديم.",
  "Last location update": "آخر تحديث للموقع",
  "Activity recognition": "التعرّف على النشاط",
  "Administrator account": "حساب المسؤول",
  "Your administrator access is protected by your assigned role and permissions.": "تحمي صلاحيات دورك وصولك الإداري.",
  "Sign out": "تسجيل الخروج",
  "No records returned.": "لا توجد سجلات.",
  "Vendor API global settings": "إعدادات API العامة للمتاجر",
  "Owner-only global control for e-commerce API credentials and access.": "تحكم خاص بمالك المنصة في بيانات اعتماد المتاجر الإلكترونية والوصول إليها.",
  "Status: Enabled": "الحالة: مفعّل",
  "Status: Disabled": "الحالة: متوقف",
  "Enable Vendor API": "تفعيل API للمتاجر",
  "Disable Vendor API": "إيقاف API للمتاجر",
  "Vendor API applications": "طلبات تكامل API للمتاجر",
  "Approve": "موافقة",
  "Suspend": "تعليق",
  "Revoke": "إلغاء",
  "Reset completed": "اكتملت إعادة الضبط",
  "Records scheduled for removal": "السجلات التي سيتم حذفها",
  "Permanently reset test environment": "إعادة تهيئة بيئة الاختبار نهائياً",
  "Other Auth logins to delete": "حسابات الدخول الأخرى التي سيتم حذفها",
  "Automation history": "سجل الأتمتة",
  "Compliance incidents": "حوادث الامتثال",
  "Support cases": "طلبات الدعم",
  "Saving…": "جارٍ الحفظ…",
  "API access approved.": "تمت الموافقة على وصول API.",
  "BUSINESS APP": "تطبيق الأعمال",
  "Open workspace →": "فتح مساحة العمل ←",
  "Create customer-care case": "إنشاء حالة لخدمة العملاء",
  "Case subject": "موضوع الحالة",
  "Case description": "وصف الحالة",
  "Create case": "إنشاء الحالة",
  "Record safety incident": "تسجيل حادث سلامة",
  "Incident description": "وصف الحادث",
  "Record incident": "تسجيل الحادث",
  "Assign existing Auth user": "تعيين مستخدم مصادقة موجود",
  "Auth user UUID": "معرّف مستخدم المصادقة",
  "Staff full name": "الاسم الكامل للموظف",
  "Department role": "الدور الوظيفي",
  "Assign staff role": "تعيين دور الموظف",
  "Delivery handling allowances": "مدد معالجة التوصيل",
  "Rider location verification": "التحقق من موقع السائق",
  "These controls apply to GPS checks before pickup, delivery and return. Geofence radius: 25–500 metres. Maximum accepted GPS accuracy: 5–300 metres. Every change is audited.": "تُطبق هذه الإعدادات على التحقق من GPS قبل الاستلام والتسليم والإرجاع. نطاق الموقع من 25 إلى 500 متر. أقصى دقة GPS مقبولة من 5 إلى 100 متر. يتم تسجيل كل تغيير في سجل التدقيق.",
  "Pickup geofence (metres)": "نطاق موقع الاستلام (متر)",
  "Delivery geofence (metres)": "نطاق موقع التسليم (متر)",
  "Maximum GPS accuracy (metres)": "أقصى دقة GPS (متر)",

  "Save setting": "حفظ الإعداد",
  "Global support contact": "بيانات الاتصال العامة للدعم",
  "RABTA receiving account": "حساب استقبال مدفوعات RABTA",
  "Save receiving account": "حفظ حساب الاستقبال",
  "Start": "بدء",
  "View Civil ID front": "عرض الوجه الأمامي للبطاقة المدنية",
  "View Civil ID back": "عرض الوجه الخلفي للبطاقة المدنية",
  "Approve rider": "الموافقة على السائق",
  "Request resubmission": "طلب إعادة الإرسال",
  "Reject": "رفض",
  "Verify vendor contact": "التحقق من جهة اتصال المتجر",
  "No Vendor API applications yet.": "لا توجد طلبات تكامل API للمتاجر حتى الآن.",
  "Fresh environment reset completed": "تمت إعادة تهيئة البيئة بنجاح",
  "Full reset preview — irreversible": "معاينة إعادة التهيئة الكاملة — إجراء لا يمكن التراجع عنه",
  "Type this exact phrase to enable reset:": "اكتب العبارة التالية حرفياً لتفعيل إعادة التهيئة:",
  "MORE WORKSPACES": "مساحات عمل إضافية",
  "Only the Platform Owner can manage global Vendor API settings.": "يمكن لمالك المنصة فقط إدارة إعدادات API العامة للمتاجر.",
  "Vendor API enabled globally.": "تم تفعيل API للمتاجر على مستوى المنصة.",
  "Vendor API disabled globally.": "تم إيقاف API للمتاجر على مستوى المنصة.",
  "API order intake and signed webhook delivery are still staged and must not be treated as live.": "استقبال طلبات API وإرسال إشعارات الويب الموقعة لا يزالان قيد التجهيز ولم يتم تفعيلهما.",
  "A secure document link could not be created.": "تعذر إنشاء رابط آمن للمستند.",
  "API accounts": "حسابات API",
  "API credentials": "بيانات اعتماد API",
  "API ledger": "سجل API المالي",
  "API top-ups": "شحنات API",
  "API webhooks": "Webhooks الخاصة بـ API",
  "Access is restricted by your assigned administrator permissions.": "الوصول مقيّد بصلاحيات المسؤول المسندة إليك.",
  "Active deliveries": "التوصيلات النشطة",
  "Address change distance and approval tier are included in the case details. Select one explicit decision.": "تتضمن تفاصيل الحالة مسافة تغيير العنوان ومستوى الموافقة. اختر قرارًا واحدًا صريحًا.",
  "Address change request rejected.": "تم رفض طلب تغيير العنوان.",
  "Approve new address": "الموافقة على العنوان الجديد",
  "Authorize one-time action": "اعتماد إجراء لمرة واحدة",
  "Authorize return": "اعتماد الإرجاع",
  "Cancel": "إلغاء",
  "Case resolved.": "تم حل الحالة.",
  "Case started.": "بدأت معالجة الحالة.",
  "Category: ": "الفئة: ",
  "Civil ID back": "الهوية المدنية (الخلف)",
  "Civil ID front": "الهوية المدنية (الأمام)",
  "Civil ID: ": "الرقم المدني: ",
  "Continue with reset": "متابعة إعادة الضبط",
  "Customer Care approved the proposed delivery address.": "وافقت خدمة العملاء على عنوان التوصيل المقترح.",
  "Customer Care authorized one critical action without GPS verification.": "اعتمدت خدمة العملاء إجراءً حرجًا واحدًا دون التحقق من GPS.",
  "Customer Care authorized return to vendor.": "اعتمدت خدمة العملاء الإرجاع إلى المتجر.",
  "Customer Care rejected return request.": "رفضت خدمة العملاء طلب الإرجاع.",
  "Customer Care rejected the address change request.": "رفضت خدمة العملاء طلب تغيير العنوان.",
  "Customer Care rejected the location exception.": "رفضت خدمة العملاء استثناء الموقع.",
  "Delivered orders": "الطلبات المسلّمة",
  "Delivery batches": "دفعات التوصيل",
  "Delivery orders": "طلبات التوصيل",
  "Did you complete and pass this contact check? Confirm only after speaking with the rider or vendor.": "هل أكملت فحص التواصل هذا واجتزته؟ أكّد فقط بعد التحدث مع السائق أو المتجر.",
  "Enter a note before requesting an update.": "أدخل ملاحظة قبل طلب التحديث.",
  "Enter a rejection reason first.": "أدخل سبب الرفض أولًا.",
  "Enter a review note first.": "أدخل ملاحظة المراجعة أولًا.",
  "Enter a whole number from 0 to 60.": "أدخل عددًا صحيحًا من 0 إلى 60.",
  "Enter confirmation phrase": "أدخل عبارة التأكيد",
  "Environment reset failed.": "فشلت إعادة ضبط البيئة.",
  "Final confirmation required": "مطلوب تأكيد نهائي",
  "Hide details ▲": "إخفاء التفاصيل ▲",
  "Incident investigation started.": "بدأ التحقيق في الحادثة.",
  "Incident recorded.": "تم تسجيل الحادثة.",
  "Incident resolved.": "تم حل الحادثة.",
  "Investigate": "تحقيق",
  "Local call": "مكالمة محلية",
  "Local call check": "فحص المكالمة المحلية",
  "Local call check saved.": "تم حفظ فحص المكالمة المحلية.",
  "Local call checked": "تم فحص المكالمة المحلية",
  "✓ Local call checked": "✓ تم فحص المكالمة المحلية",
  "Location exception rejected.": "تم رفض استثناء الموقع.",
  "Mark WhatsApp checked": "تحديد فحص واتساب كمكتمل",
  "Mark local call checked": "تحديد فحص المكالمة المحلية كمكتمل",
  "More": "المزيد",
  "More workspaces": "مساحات عمل أخرى",
  "New delivery address approved.": "تمت الموافقة على عنوان التوصيل الجديد.",
  "No contact number is recorded for this account.": "لا يوجد رقم تواصل مسجل لهذا الحساب.",
  "Not completed / failed": "لم يكتمل / فشل",
  "Not provided": "غير متوفر",
  "One-time location exception authorized.": "تم اعتماد استثناء موقع لمرة واحدة.",
  "Only the RABTA owner can access the test-data reset.": "يمكن لمالك RABTA فقط الوصول إلى إعادة ضبط بيانات الاختبار.",
  "Open support cases": "حالات الدعم المفتوحة",
  "Optional review note or update request reason": "ملاحظة مراجعة أو سبب طلب التحديث (اختياري)",
  "Other Admin staff to remove": "موظفو الإدارة الآخرون المطلوب حذفهم",
  "Owner-only maintenance. Review the exact record counts before confirming any deletion.": "صيانة خاصة بالمالك فقط. راجع أعداد السجلات بدقة قبل تأكيد أي حذف.",
  "Pending": "قيد الانتظار",
  "Pending orders": "الطلبات قيد الانتظار",
  "Pending · complete both contact checks before verification.": "قيد الانتظار · أكمل فحصي التواصل قبل التحقق.",
  "People": "الأشخاص",
  "Please update your contact details.": "يرجى تحديث بيانات التواصل الخاصة بك.",
  "Please update your identity/contact details.": "يرجى تحديث بيانات الهوية/التواصل الخاصة بك.",
  "Private rider documents": "مستندات السائقين الخاصة",
  "RABTA account": "حساب RABTA",
  "RABTA record": "سجل RABTA",
  "Receiving account saved.": "تم حفظ حساب الاستقبال.",
  "Reject exception": "رفض الاستثناء",
  "Reject request": "رفض الطلب",
  "Reject return": "رفض الإرجاع",
  "Request update": "طلب تحديث",
  "Reset test environment": "إعادة ضبط بيئة الاختبار",
  "Resetting…": "جارٍ إعادة الضبط…",
  "Resolve": "حل",
  "Resubmission requested.": "تم طلب إعادة التقديم.",
  "Return authorized. Rider must return package to vendor.": "تم اعتماد الإرجاع. يجب على السائق إعادة الطرد إلى المتجر.",
  "Return request rejected.": "تم رفض طلب الإرجاع.",
  "Review details ▼": "عرض التفاصيل ▼",
  "Review note / reason for update request": "ملاحظة المراجعة / سبب طلب التحديث",
  "Review the rider's reason and contact-attempt evidence before deciding. A return still requires the rider to reach the vendor geofence.": "راجع سبب السائق وأدلة محاولات التواصل قبل اتخاذ القرار. لا يزال الإرجاع يتطلب وصول السائق إلى النطاق الجغرافي للمتجر.",
  "Rider": "السائق",
  "Rider address-change requests": "طلبات تغيير عنوان السائقين",
  "Rider approved.": "تمت الموافقة على السائق.",
  "Rider customer address change request": "طلب السائق تغيير عنوان العميل",
  "Rider earnings": "أرباح السائقين",
  "Rider location exceptions": "استثناءات موقع السائقين",
  "Rider location verification requires Customer Care": "التحقق من موقع السائق يتطلب خدمة العملاء",
  "Rider payouts": "مدفوعات السائقين",
  "Rider photo": "صورة السائق",
  "Rider profiles": "ملفات السائقين",
  "Rider return request requires Customer Care": "طلب إرجاع السائق يتطلب خدمة العملاء",
  "Rider return requests": "طلبات إرجاع السائقين",
  "Rider tasks": "مهام السائقين",
  "Rider verification rejected.": "تم رفض التحقق من السائق.",
  "Riders awaiting review": "سائقون بانتظار المراجعة",
  "Safety": "السلامة",
  "Safety incident": "حادثة سلامة",
  "Staff and permissions": "الموظفون والصلاحيات",
  "Staff role assigned.": "تم تعيين دور الموظف.",
  "Support WhatsApp (international digits only)": "واتساب الدعم (أرقام دولية فقط)",
  "Support availability (Arabic)": "ساعات توفر الدعم (بالعربية)",
  "Support availability (English)": "ساعات توفر الدعم (بالإنجليزية)",
  "Support case created.": "تم إنشاء حالة الدعم.",
  "Support email": "البريد الإلكتروني للدعم",
  "Support introduction (Arabic)": "رسالة الدعم التمهيدية (بالعربية)",
  "Support introduction (English)": "رسالة الدعم التمهيدية (بالإنجليزية)",
  "The rider is paused. Authorize only this one critical action after reviewing the GPS failure evidence.": "السائق متوقف مؤقتًا. اعتمد هذا الإجراء الحرج الواحد فقط بعد مراجعة أدلة فشل GPS.",
  "These contact details and guidance messages are shared from the central platform settings across RABTA apps. Leave a channel blank to hide it from users.": "تُشارك بيانات التواصل ورسائل الإرشاد هذه من إعدادات المنصة المركزية عبر تطبيقات RABTA. اترك القناة فارغة لإخفائها عن المستخدمين.",
  "This rider has not uploaded this document.": "لم يرفع هذا السائق هذا المستند.",
  "Unable to open WhatsApp on this device.": "تعذر فتح واتساب على هذا الجهاز.",
  "Unable to open the phone dialler.": "تعذر فتح تطبيق الاتصال.",
  "Unable to open the secure document link on this device.": "تعذر فتح رابط المستند الآمن على هذا الجهاز.",
  "Unable to update API account.": "تعذر تحديث حساب API.",
  "Unassigned": "غير معيّن",
  "Update requested.": "تم طلب التحديث.",
  "Vendor": "المتجر",
  "Vendor API account": "حساب API للمتجر",
  "Vendor contact verified successfully.": "تم التحقق من تواصل المتجر بنجاح.",
  "Vendor contact verified.": "تم التحقق من تواصل المتجر.",
  "Vendor no.: ": "رقم المتجر: ",
  "Vendor payment records": "سجلات مدفوعات المتاجر",
  "Vendor profiles": "ملفات المتاجر",
  "Vendor status requests": "طلبات حالة المتاجر",
  "Vendor update requested.": "تم طلب تحديث المتجر.",
  "Vendor wallets": "محافظ المتاجر",
  "Vendors awaiting review": "متاجر بانتظار المراجعة",
  "Wallet transactions": "معاملات المحافظ",
  "WhatsApp check": "فحص واتساب",
  "WhatsApp checked": "تم فحص واتساب",
  "✓ WhatsApp checked": "✓ تم فحص واتساب",
  "WhatsApp contact check saved.": "تم حفظ فحص تواصل واتساب.",
  "Yes, passed": "نعم، تم الاجتياز",
  "Your role does not have audit access.": "ليس لدورك صلاحية الوصول إلى التدقيق.",
  "Your role does not have automation access.": "ليس لدورك صلاحية الوصول إلى الأتمتة.",
  "Your role does not have compliance access.": "ليس لدورك صلاحية الوصول إلى الامتثال.",
  "Your role does not have customer-care access.": "ليس لدورك صلاحية الوصول إلى خدمة العملاء.",
  "Your role does not have directory access.": "ليس لدورك صلاحية الوصول إلى الدليل.",
  "Your role does not have operations access.": "ليس لدورك صلاحية الوصول إلى العمليات.",
  "Your role does not have settings access.": "ليس لدورك صلاحية الوصول إلى الإعدادات.",
  "Your role does not have staff access.": "ليس لدورك صلاحية الوصول إلى الموظفين.",
  "Mobile:": "الهاتف:",
  "Severity:": "الخطورة:",
  "Cancelled orders": "الطلبات الملغاة",
  "Search cancelled orders": "البحث في الطلبات الملغاة",
  "RBT number, vendor reference, vendor or customer": "رقم RBT أو مرجع المتجر أو المتجر أو العميل",
  "No cancelled orders found.": "لا توجد طلبات ملغاة.",
  "Cancelled:": "تاريخ الإلغاء:",
  "Reason:": "السبب:",
  "Delivery charge:": "رسوم التوصيل:",
  "Refund to wallet:": "المبلغ المسترد إلى المحفظة:",
  "Cancellation charge:": "رسوم الإلغاء:",
  "Case status:": "حالة الحالة:",
  "Open": "مفتوحة",
  "Reviewing": "قيد المراجعة",
  "Resolved": "تمت المعالجة",
  "Replacement order:": "طلب الاستبدال:",
  "Resolution note": "ملاحظة المعالجة",
  "Required to resolve a case": "مطلوبة لإغلاق الحالة",
  "Save case": "حفظ الحالة",
  "Case saved.": "تم حفظ الحالة.",
  "Create replacement order": "إنشاء طلب استبدال",
  "Replacement order created": "تم إنشاء طلب الاستبدال",
  "Create a NEW order from this cancelled order? The cancelled order stays cancelled and the vendor must pay for the new one before riders see it.": "هل تريد إنشاء طلب جديد من هذا الطلب الملغى؟ يبقى الطلب الملغى ملغياً ويجب على المتجر دفع قيمة الطلب الجديد قبل أن يراه السائقون.",
  "Create": "إنشاء",
  "Show case history": "عرض سجل الحالة",
  "No history yet.": "لا يوجد سجل بعد.",
  "Choose a case status.": "اختر حالة.",
  "Write a resolution note (at least 5 characters) before resolving.": "اكتب ملاحظة معالجة (5 أحرف على الأقل) قبل الإغلاق.",
  "Call": "اتصال",
  "check passed and acknowledged.": "تم اجتياز الفحص والإقرار به.",
  "updated and audited.": "تم التحديث والتدقيق.",
  "saved for all RABTA apps.": "تم الحفظ لجميع تطبيقات RABTA.",
  "must be a whole number from": "يجب أن يكون عددًا صحيحًا من",
  "Only the Platform Owner login and role remain. Platform settings, payment account configuration, pricing configuration, payout settings, admin roles and rider help content were preserved.": "يبقى فقط تسجيل دخول مالك المنصة ودوره. تم الحفاظ على إعدادات المنصة وإعداد حساب الدفع وإعدادات التسعير وإعدادات الدفعات وأدوار المسؤولين ومحتوى مساعدة السائقين.",
  "The Platform Owner login and role will be preserved. All other Auth logins, vendor/rider accounts, orders, financial records, compliance/operations records, automation history and private rider documents will be deleted. Complete admin/security audit history will be preserved. Platform settings, payment receiving-account configuration, pricing/payout settings, admin roles and rider help content will remain.": "سيتم الاحتفاظ بتسجيل دخول مالك المنصة ودوره. سيتم حذف جميع حسابات تسجيل الدخول الأخرى وحسابات المتاجر/السائقين والطلبات والسجلات المالية وسجلات الامتثال/العمليات وسجل الأتمتة ومستندات السائقين الخاصة. سيتم الاحتفاظ بسجل التدقيق الإداري/الأمني كاملًا. ستبقى إعدادات المنصة وإعداد حساب استقبال المدفوعات وإعدادات التسعير/الدفعات وأدوار المسؤولين ومحتوى مساعدة السائقين.",
  "This permanently removes all non-Owner Auth accounts, Vendor and Rider profiles, orders, financial records, operations, compliance records, automation history and private rider documents. Complete admin/security audit history will be preserved, along with the active Platform Owner login and role, admin role definitions, platform settings, payment accounts, pricing and payout configuration, and rider help content. Continue only if this is the intended fresh start.": "يؤدي هذا إلى حذف جميع حسابات المصادقة غير الخاصة بالمالك وملفات المتاجر والسائقين والطلبات والسجلات المالية والعمليات وسجلات الامتثال وسجل الأتمتة ومستندات السائقين الخاصة بشكل نهائي. سيتم الاحتفاظ بسجل التدقيق الإداري/الأمني كاملًا، إضافة إلى تسجيل دخول مالك المنصة النشط ودوره وتعريفات أدوار المسؤولين وإعدادات المنصة وحسابات الدفع وإعدادات التسعير والدفعات ومحتوى مساعدة السائقين. تابع فقط إذا كانت هذه هي البداية الجديدة المقصودة.",
 "ADMINISTRATION": "الإدارة",
 "Clear": "مسح",
 "Search": "بحث",
  "Rider settings": "إعدادات السائقين",
  "New rider task acceptance": "قبول مهام جديدة للسائقين",
  "Pause new task acceptance": "إيقاف قبول المهام الجديدة",
  "Resume new task acceptance": "استئناف قبول المهام الجديدة",
  "Reason for control change": "سبب تغيير الإعداد",
  "Live rider activity": "نشاط السائقين المباشر",
  "Moving": "يتحرك",
  "Stationary": "متوقف",
  "Moving towards": "يتحرك باتجاه الوجهة",
  "Moving away": "يتحرك بعيداً عن الوجهة",
  "Delivery Evidence": "إثباتات التوصيل",
  "Proof of Pickup": "إثبات الاستلام",
  "Proof of Delivery": "إثبات التسليم",
};
const matchNativeArabic=createArabicMatcher(NATIVE_AR);
function nativeArabic(value:string,language:'en'|'ar'){
 if(language!=='ar')return value;
 const trimmed=value.trim();
 const translated=NATIVE_AR[trimmed];
 if(translated)return value.replace(trimmed,translated);
 return matchNativeArabic(value.replace(/\bPayment:/g,'الدفع:').replace(/\bStatus:/g,'الحالة:').replace(/\bCustomer:/g,'العميل:').replace(/\bVendor:/g,'المتجر:').replace(/\bRider:/g,'السائق:').replace(/\bPending\b/g,'قيد الانتظار').replace(/\bActive\b/g,'نشط').replace(/\bDelivered\b/g,'تم التسليم').replace(/\bCancelled\b/g,'ملغي').replace(/\bAssigned\b/g,'تم التعيين').replace(/\bUnassigned\b/g,'غير معيّن').replace(/\bApproved\b/g,'موافق عليه').replace(/\bRejected\b/g,'مرفوض').replace(/\bSuspended\b/g,'معلّق').replace(/\bRevoked\b/g,'ملغى').replace(/\bBlock\s+/g,'قطعة ').replace(/\bStreet\s+/g,'شارع ').replace(/\bBuilding\s+/g,'مبنى ').replace(/\bVendor API\b/g,'API المتاجر').replace(/\bKWD\b/g,'د.ك'));
}
function alertAr(title:string,message?:string,buttons?:AlertButton[],options?:AlertOptions){
 const l=getCurrentLanguage();
 Alert.alert(nativeArabic(title,l),message?nativeArabic(message,l):message,buttons?.map(b=>b.text?{...b,text:nativeArabic(b.text,l)}:b),options);
}
function Text(props:React.ComponentProps<typeof RNText>){
 const {language,isRTL}=useRabtaPreferences();
 return <RNText {...props} style={[{writingDirection:isRTL?'rtl':'ltr',textAlign:isRTL?'right':'left'},props.style]}>{React.Children.map(props.children,child=>typeof child==='string'?nativeArabic(child,language):child)}</RNText>;
}
function TextInput(props:React.ComponentProps<typeof RNTextInput>){
 const {language,isRTL}=useRabtaPreferences();
 const ltrField=props.keyboardType==='email-address'||props.keyboardType==='phone-pad'||props.keyboardType==='number-pad'||props.keyboardType==='decimal-pad'||props.secureTextEntry||props.autoCapitalize==='none';
 return <RNTextInput {...props} placeholder={props.placeholder?nativeArabic(props.placeholder,language):undefined} style={[{writingDirection:ltrField?'ltr':isRTL?'rtl':'ltr',textAlign:ltrField?'left':isRTL?'right':'left'},props.style]}/>;
}

const labels: Record<string, string> = {
  orders_pending: 'Pending orders',
  orders_active: 'Active deliveries',  orders_delivered: 'Delivered orders',
  riders_pending: 'Riders awaiting review',
  vendors_pending: 'Vendors awaiting review',
  support_open: 'Open support cases',
};
const RESET_PHRASE = 'RESET RABTA TEST ENVIRONMENT';

type CancelledHist={created_at:string;actor_name:string|null;action:string;details:Record<string,unknown>|null};
function CancelledOrdersPanel({st,canManage}:{st:ReturnType<typeof createAdminStyles>;canManage:boolean}){
  const [rows,setRows]=useState<(CancelledRow&Record<string,unknown>)[]>([]);
  const [search,setSearch]=useState('');
  const [drafts,setDrafts]=useState<Record<string,{status:string;note:string}>>({});
  const [history,setHistory]=useState<Record<string,CancelledHist[]>>({});
  const [busy,setBusy]=useState('');
  const [msg,setMsg]=useState('');
  const [err,setErr]=useState('');
  const load=useCallback(async()=>{
    const {data,error:e}=await supabase.rpc('rabta_admin_list_cancelled_orders',{p_search:search.trim()||null});
    if(e)setErr(e.message);else{setErr('');setRows((data??[]) as (CancelledRow&Record<string,unknown>)[]);}
  },[search]);
  useEffect(()=>{void load();},[load]);
  const draft=(r:CancelledRow)=>drafts[r.order_id]??{status:r.case_status,note:String((r as Record<string,unknown>).resolution_note??'')};
  async function loadHistory(id:string){
    const {data,error:e}=await supabase.rpc('rabta_admin_cancelled_order_history',{p_order_id:id});
    if(e)setErr(e.message);else setHistory(o=>({...o,[id]:(data??[]) as CancelledHist[]}));
  }
  async function save(r:CancelledRow){
    const d=draft(r);const problem=validateCaseUpdate(d.status,d.note);
    if(problem){setErr(problem);return;}
    setBusy(r.order_id);setErr('');setMsg('');
    const {error:e}=await supabase.rpc('rabta_admin_resolve_cancelled_order',{p_order_id:r.order_id,p_status:d.status,p_note:d.note.trim()||null});
    setBusy('');
    if(e){setErr(e.message);return;}
    setMsg('Case saved.');setDrafts(o=>{const n={...o};delete n[r.order_id];return n;});
    await load();if(history[r.order_id])await loadHistory(r.order_id);
  }
  async function replace(r:CancelledRow){
    const run=async()=>{
      setBusy(r.order_id);setErr('');setMsg('');
      const {data,error:e}=await supabase.rpc('rabta_admin_create_replacement_order',{p_order_id:r.order_id,p_note:draft(r).note.trim()||null});
      setBusy('');
      if(e){setErr(e.message);return;}
      const o=(data??{}) as {order_number?:string;vendor_order_number?:string};
      setMsg('Replacement order created: '+(o.vendor_order_number?o.vendor_order_number+' · ':'')+(o.order_number??''));
      await load();if(history[r.order_id])await loadHistory(r.order_id);
    };
    alertAr('Create replacement order','Create a NEW order from this cancelled order? The cancelled order stays cancelled and the vendor must pay for the new one before riders see it.',[{text:'Cancel',style:'cancel'},{text:'Create',onPress:()=>void run()}]);
  }
  return <View style={st.card}>
    <Text style={st.rowTitle}>Cancelled orders</Text>
    <TextInput value={search} onChangeText={setSearch} placeholder="RBT number, vendor reference, vendor or customer" style={st.input}/>
    {err?<Text style={st.error}>{err}</Text>:null}
    {msg?<Text style={st.copy}>{msg}</Text>:null}
    {rows.length===0?<Text style={st.copy}>No cancelled orders found.</Text>:rows.map(r=>{
      const d=draft(r);const hist=history[r.order_id];const x=r as Record<string,unknown>;
      return <View key={r.order_id} style={{paddingVertical:12,borderBottomWidth:1,borderBottomColor:'#8884'}}>
        <Text style={st.rowTitle}>{String(x.vendor_order_number??'—')} · {String(x.order_number)}</Text>
        <Text style={st.copy}>{String(x.vendor_name??'—')} · {String(x.vendor_number??'')}</Text>
        <Text style={st.copy}>Customer: {String(x.customer_name??'—')}</Text>
        <Text style={st.copy}>Cancelled: {x.cancelled_at?formatDateTime(String(x.cancelled_at), getCurrentLanguage()):'—'}</Text>
        <Text style={st.copy}>Reason: {String(x.reason??'—')}</Text>
        <Text style={st.copy}>Delivery charge: {money(x.service_fee)} KWD</Text>
        <Text style={st.copy}>Refund to wallet: {money(x.refund_amount)} KWD</Text>
        <Text style={st.copy}>Cancellation charge: {money(x.charge_amount)} KWD</Text>
        <Text style={st.copy}>Payment: {String(x.payment_status??'—').replace(/_/g,' ')}</Text>
        <Text style={st.copy}>Case status: {d.status==='open'?'Open':d.status==='reviewing'?'Reviewing':'Resolved'}</Text>
        {r.replacement_order_id?<Text style={st.copy}>Replacement order: {String(x.replacement_vendor_order_number??'')} · {String(x.replacement_order_number??'')}</Text>:null}
        {canManage?<View>
          <View style={st.actions}>{CASE_STATUSES.map(s=><Pressable key={s} disabled={busy===r.order_id} style={st.smallButton} onPress={()=>setDrafts(o=>({...o,[r.order_id]:{...d,status:s}}))}><Text style={st.secondaryText}>{(d.status===s?'● ':'')+(s==='open'?'Open':s==='reviewing'?'Reviewing':'Resolved')}</Text></Pressable>)}</View>
          <TextInput value={d.note} onChangeText={v=>setDrafts(o=>({...o,[r.order_id]:{...d,note:v}}))} placeholder="Required to resolve a case" multiline style={st.input}/>
          <View style={st.actions}>
            <Pressable disabled={busy===r.order_id} style={st.smallButton} onPress={()=>void save(r)}><Text style={st.secondaryText}>Save case</Text></Pressable>
            {canCreateReplacement(r,canManage)?<Pressable disabled={busy===r.order_id} style={st.smallButton} onPress={()=>void replace(r)}><Text style={st.secondaryText}>Create replacement order</Text></Pressable>:null}
          </View>
        </View>:null}
        <Pressable style={st.smallButton} onPress={()=>void loadHistory(r.order_id)}><Text style={st.secondaryText}>Show case history</Text></Pressable>
        {hist&&hist.length===0?<Text style={st.copy}>No history yet.</Text>:null}
        {(hist??[]).map((h,i)=><Text key={i} style={st.copy}>{formatDateTime(h.created_at, getCurrentLanguage())} · {h.actor_name??'Vendor'} · {String(h.action).replace(/[_.]/g,' ')}{h.details&&(h.details.note||h.details.reason)?' · '+String(h.details.note??h.details.reason):''}</Text>)}
      </View>;
    })}
  </View>;
}

export default function AdminDashboard({ permissions, onSignOut }: { permissions: string[]; onSignOut: () => void }) {
  const { isDark, isRTL } = useRabtaPreferences();
  const st = createAdminStyles(isDark, isRTL);
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [trackingRows, setTrackingRows] = useState<Row[]>([]);
  const [section, setSection] = useState<Section>('overview');
  const [opInput, setOpInput] = useState('');
  const [opQuery, setOpQuery] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [resetPreview, setResetPreview] = useState<ResetPreview | null>(null);
  const [resetResult, setResetResult] = useState<ResetResult | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [reviewNote, setReviewNote] = useState('');
  const [vendorReviewNotes, setVendorReviewNotes] = useState<Record<string, string>>({});
  const [expandedComplianceId, setExpandedComplianceId] = useState<string | null>(null);
  const [pendingContactCheck, setPendingContactCheck] = useState<{record:Row;kind:'whatsapp'|'call'}|null>(null);
  const [settingValues, setSettingValues] = useState({ pickup_handling_minutes: '5', customer_handover_minutes: '5', rider_pickup_geofence_m: '100', rider_delivery_geofence_m: '100', rider_location_max_accuracy_m: '300' });
  const [supportValues, setSupportValues] = useState({ support_whatsapp: '', support_email: '', support_message_en: '', support_message_ar: '', support_hours_en: '', support_hours_ar: '' });
  const [newCase, setNewCase] = useState({ category: 'delivery', priority: 'normal', subject: '', description: '' });
  const [newIncident, setNewIncident] = useState({ category: 'safety', severity: 'medium', description: '' });
  const [newStaff, setNewStaff] = useState({ user_id: '', full_name: '', role_key: 'customer_care' });
  const [paymentAccount, setPaymentAccount] = useState({ label: '', holder: '', bank: '', iban: '', wamd: '', instructions: '' });
  const [apiAccounts,setApiAccounts]=useState<any[]>([]);
  const [apiVendors,setApiVendors]=useState<any[]>([]);
  const [apiGlobalEnabled,setApiGlobalEnabled]=useState(false);
  const [apiBusy,setApiBusy]=useState(false);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(()=>{if(!error)return;const timer=setTimeout(()=>setError(''),7000);return()=>clearTimeout(timer);},[error]);

  const isOwner = permissions.includes('*');
  const can = (permission: string) => isOwner || permissions.includes(permission);

  async function openRiderDocument(pathValue: unknown) {
    const path = String(pathValue ?? '').trim();
    if (!path) { setError('This rider has not uploaded this document.'); return; }
    const { data, error: storageError } = await supabase.storage.from('rider-private-documents').createSignedUrl(path, 300);
    if (storageError) { setError(storageError.message); return; }
    if (!data?.signedUrl) { setError('A secure document link could not be created.'); return; }
    try { await Linking.openURL(data.signedUrl); }
    catch { setError('Unable to open the secure document link on this device.'); }
  }

  async function acknowledgeContactCheck(record: Row, kind: 'whatsapp' | 'call') {
    const isRider = record._record_type === 'rider_verification';
    const phone = String(isRider ? record.whatsapp_mobile ?? '' : record.mobile_number ?? '').replace(/[^0-9]/g,'');
    if (!phone) { setError('No contact number is recorded for this account.'); return; }
    try {
      setPendingContactCheck({record,kind});
      await Linking.openURL(kind === 'whatsapp' ? 'https://wa.me/' + phone : 'tel:' + phone);
    } catch {
      setPendingContactCheck(null);
      setError(kind==='whatsapp'?'Unable to open WhatsApp on this device.':'Unable to open the phone dialler.');
    }
  }

  function renderComplianceRecord(r: Row, index: number) {
    const id=String(r.user_id??r.id??index);
    const type=String(r._record_type??'incident');
    const expanded=expandedComplianceId===id;
    const rider=type==='rider_verification';
    const vendor=type==='vendor_verification';
    const name=String(rider?r.full_name??'Rider':vendor?r.business_name??'Vendor':r.title??r.category??'Safety incident');
    const status=String(rider?r.verification_status??'unsubmitted':vendor?r.contact_verification_status??r.account_status??'pending':r.status??'open').replaceAll('_',' ');
    const wa=Boolean(r.whatsapp_contact_checked);
    const call=Boolean(r.local_call_checked);
    const canVerify=rider?can('riders.verify'):can('vendors.manage');
    const note=vendorReviewNotes[id]??'';
    return <View key={id} style={st.complianceCard}>
      <Pressable onPress={()=>setExpandedComplianceId(expanded?null:id)} style={st.complianceHeader}>
        <View style={{flex:1}}><Text style={st.rowTitle}>{name}</Text><Text style={st.copy}>{rider?'Rider':vendor?'Vendor':'Safety'} · {status} {(rider||vendor)?' · '+(wa?'✓':'○')+' WhatsApp · '+(call?'✓':'○')+' Call':''}</Text><Text style={st.previewLabel}>{expanded?'Hide details ▲':'Review details ▼'}</Text></View>
      </Pressable>
      {expanded&&<View style={st.complianceDetails}>
        <Text style={st.copy}>{rider?'Civil ID: '+String(r.civil_id_number??'Not provided')+' · Mobile: '+String(r.whatsapp_mobile??'Not provided'):vendor?'Vendor no.: '+String(r.vendor_number??'—')+' · Mobile: '+String(r.mobile_number??'Not provided'):'Category: '+String(r.category??'safety')+' · Severity: '+String(r.severity??'—')}</Text>
        {rider&&<View style={st.actions}><Pressable style={st.smallButton} onPress={()=>void openRiderDocument(r.civil_id_front_path)}><Text style={st.secondaryText}>Civil ID front</Text></Pressable><Pressable style={st.smallButton} onPress={()=>void openRiderDocument(r.civil_id_back_path)}><Text style={st.secondaryText}>Civil ID back</Text></Pressable><Pressable style={st.smallButton} onPress={()=>void openRiderDocument(r.profile_photo_path)}><Text style={st.secondaryText}>Rider photo</Text></Pressable></View>}
        {(rider||vendor)&&canVerify&&<View>
          <View style={st.actions}><Pressable style={[st.smallButton,wa&&st.checkComplete]} onPress={()=>void acknowledgeContactCheck(r,'whatsapp')}><Text style={[st.secondaryText,wa&&st.checkCompleteText]}>{wa?'✓ WhatsApp checked':'WhatsApp'}</Text></Pressable><Pressable style={[st.smallButton,call&&st.checkComplete]} onPress={()=>void acknowledgeContactCheck(r,'call')}><Text style={[st.secondaryText,call&&st.checkCompleteText]}>{call?'✓ Local call checked':'Local call'}</Text></Pressable></View>
          <TextInput value={note} onChangeText={v=>setVendorReviewNotes(p=>({...p,[id]:v}))} placeholder='Optional review note or update request reason' style={st.input}/>
          <View style={st.actions}><Pressable disabled={!wa||!call} style={[st.smallButton,(!wa||!call)&&st.disabled]} onPress={()=>void (async()=>{const result=rider?await supabase.rpc('rabta_admin_review_rider_verification',{p_user_id:id,p_decision:'approved',p_note:null}):await supabase.rpc('rabta_admin_update_vendor_contact_check',{p_user_id:id,p_whatsapp_checked:true,p_call_checked:true,p_status:'verified',p_note:note||null});if(result.error)setError(result.error.message);else{setNotice(rider?'Rider approved.':'Vendor contact verified successfully.');void load();}})()}><Text style={st.secondaryText}>{(!wa||!call)?'Pending':rider?'Approve rider':'Verify vendor contact'}</Text></Pressable>
          <Pressable style={st.smallButton} onPress={()=>void (async()=>{const result=rider?await supabase.rpc('rabta_admin_review_rider_verification',{p_user_id:id,p_decision:'request_resubmission',p_note:note.trim()||'Please update your identity/contact details.'}):await supabase.rpc('rabta_admin_update_vendor_contact_check',{p_user_id:id,p_whatsapp_checked:wa,p_call_checked:call,p_status:'update_requested',p_note:note.trim()||'Please update your contact details.'});if(result.error)setError(result.error.message);else{setNotice('Update requested.');void load();}})()}><Text style={st.secondaryText}>Request update</Text></Pressable></View>
          {(!wa||!call)&&<Text style={st.previewLabel}>Pending · complete both contact checks before verification.</Text>}
          {!!r.review_note&&<Text style={st.copy}>Review note: {String(r.review_note)}</Text>}{!!r.contact_verification_note&&<Text style={st.copy}>Contact note: {String(r.contact_verification_note)}</Text>}
        </View>}
        {type==='incident'&&can('incidents.manage')&&<View style={st.actions}><Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_update_incident',{p_incident_id:String(r.id),p_status:'investigating',p_outcome_note:null,p_assigned_to:null});if(e)setError(e.message);else{setNotice('Incident investigation started.');void load();}})()}><Text style={st.secondaryText}>Investigate</Text></Pressable><Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_update_incident',{p_incident_id:String(r.id),p_status:'resolved',p_outcome_note:note||null,p_assigned_to:null});if(e)setError(e.message);else{setNotice('Incident resolved.');void load();}})()}><Text style={st.secondaryText}>Resolve</Text></Pressable></View>}
      </View>}
    </View>;
  }
  // Adds a readable "RBT-… · PP-…" reference to rows that point at an order (Customer Care, charges, incidents).
  async function withOrderRefs(list: Row[]): Promise<Row[]> {
    const ids = Array.from(new Set(list.map(r => r.order_id).filter((v): v is string => typeof v === 'string')));
    if (!ids.length) return list;
    const { data, error: refError } = await supabase.rpc('rabta_admin_order_refs', { p_order_ids: ids });
    if (refError || !data) return list;
    const refs = new Map((data as { order_id: string; order_number: string; vendor_order_number: string | null }[]).map(x => [x.order_id, [x.order_number, x.vendor_order_number].filter(Boolean).join(' · ')]));
    return list.map(r => (typeof r.order_id === 'string' && refs.has(r.order_id) ? { order_reference: refs.get(r.order_id), ...r } : r));
  }
  const load = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      if (section === 'overview') {
        const { data, error: e } = await supabase.rpc('rabta_admin_overview');
        if (e) throw e;
        setMetrics((data ?? []) as Metric[]);
        setRows([]);
      } else if (section === 'operations') {
        if (!can('orders.view') && !can('tasks.manage')) throw new Error('Your role does not have operations access.');
        const searching = opQuery.trim().length >= 2;
        const { data, error: e } = searching
          ? await supabase.rpc('rabta_admin_search_orders', { p_query: opQuery.trim(), p_limit: 100 })
          : await supabase.rpc('rabta_admin_list_operations', { p_status: null, p_limit: 100 });
        if (e) throw e;
        setRows((data ?? []) as Row[]);
      } else if (section === 'people') {
        if (!can('riders.view') && !can('vendors.view')) throw new Error('Your role does not have directory access.');
        const { data, error: e } = await supabase.rpc('rabta_admin_list_people', { p_search: null, p_kind: null });
        if (e) throw e; setRows((data ?? []) as Row[]);
        if (can('riders.view')) {
          const { data: tracking, error: trackingError } = await supabase.rpc('rabta_admin_list_rider_tracking', { p_limit: 150 });
          if (trackingError) throw trackingError;
          setTrackingRows((tracking ?? []) as Row[]);
        } else setTrackingRows([]);
      } else if (section === 'support') {
        if (!can('support.view') && !can('disputes.view')) throw new Error('Your role does not have customer-care access.');        const {data,error:e}=await supabase.rpc('rabta_admin_list_support_cases',{p_status:null,p_limit:150}); if(e) throw e; setRows(await withOrderRefs((data??[]) as Row[]));
      } else if (section === 'compliance') {
        if (!can('incidents.view') && !can('disputes.view') && !can('riders.verify') && !can('vendors.view')) throw new Error('Your role does not have compliance access.');
        const [a,b,d]=await Promise.all([
          can('incidents.view')?supabase.rpc('rabta_admin_list_incidents',{p_status:null,p_limit:150}):Promise.resolve({data:[],error:null}),
          can('riders.verify')?supabase.rpc('rabta_admin_list_rider_verification_queue'):Promise.resolve({data:[],error:null}),
          can('vendors.view')?supabase.rpc('rabta_admin_list_vendor_contact_checks'):Promise.resolve({data:[],error:null})
        ]);
        const failure=a.error??b.error??d.error;if(failure)throw failure;
        setRows([...(a.data??[]).map((x:Row)=>({...x,_record_type:'incident'})),...(b.data??[]).map((x:Row)=>({...x,_record_type:'rider_verification'})),...(d.data??[]).map((x:Row)=>({...x,_record_type:'vendor_verification'}))] as Row[]);
      } else if (section === 'finance') {
        const calls: any[]=[];
        if(can('vendor_payments.view'))calls.push(supabase.rpc('rabta_admin_list_vendor_payments',{p_status:null}));
        if(can('wallets.view'))calls.push(supabase.rpc('rabta_admin_list_vendor_wallets',{p_search:null}));
        if(can('payouts.view'))calls.push(supabase.rpc('rabta_admin_list_rider_payout_destinations',{p_status:null}));
        if(can('payment_accounts.view')||can('payment_accounts.manage'))calls.push(supabase.rpc('rabta_admin_list_payment_accounts'));
        const results=await Promise.all(calls);const failure=results.find(x=>x.error);if(failure)throw failure.error;setRows(results.flatMap(x=>(x.data??[]) as Row[]));
      } else if (section === 'automation') {
        if(!can('dashboard.view'))throw new Error('Your role does not have automation access.');
        const {data,error:e}=await supabase.rpc('rabta_admin_recent_automation_events',{p_limit:100});if(e)throw e;setRows((data??[]) as Row[]);
      } else if (section === 'audit') {
        if(!can('audit.view'))throw new Error('Your role does not have audit access.');
        const {data,error:e}=await supabase.rpc('rabta_admin_recent_audit_log',{p_limit:100});if(e)throw e;setRows((data??[]) as Row[]);
      } else if (section === 'staff') {
        if(!can('staff.view'))throw new Error('Your role does not have staff access.');
        const {data,error:e}=await supabase.rpc('rabta_admin_list_staff',{});if(e)throw e;setRows((data??[]) as Row[]);
      } else if (section === 'settings') {
        if(!can('settings.view')&&!can('settings.manage')&&!can('pricing.view')&&!can('pricing.manage'))throw new Error('Your role does not have settings access.');
        const {data,error:e}=await supabase.from('platform_settings').select('setting_key,setting_value,description,updated_at').order('setting_key');if(e)throw e;setRows((data??[]) as Row[]);
        const values=Object.fromEntries((data??[]).map((x:any)=>[x.setting_key,x.setting_value]));
        setSettingValues(v=>({...v,pickup_handling_minutes:String(values.pickup_handling_minutes??v.pickup_handling_minutes),customer_handover_minutes:String(values.customer_handover_minutes??v.customer_handover_minutes),rider_pickup_geofence_m:String(values.rider_pickup_geofence_m??v.rider_pickup_geofence_m),rider_delivery_geofence_m:String(values.rider_delivery_geofence_m??v.rider_delivery_geofence_m),rider_location_max_accuracy_m:String(values.rider_location_max_accuracy_m??v.rider_location_max_accuracy_m)}));
        setSupportValues(v=>({...v,support_whatsapp:String(values.support_whatsapp??''),support_email:String(values.support_email??''),support_message_en:String(values.support_message_en??''),support_message_ar:String(values.support_message_ar??''),support_hours_en:String(values.support_hours_en??''),support_hours_ar:String(values.support_hours_ar??'')}));
      } else if (section === 'api') {
        if(!isOwner) throw new Error('Only the Platform Owner can manage global Vendor API settings.');
        const [{data:api,error:apiError},{data:setting,error:settingError}]=await Promise.all([supabase.functions.invoke('vendor-api',{body:{action:'admin_list'}}),supabase.from('platform_settings').select('setting_value').eq('setting_key','vendor_api_global_enabled').maybeSingle()]);
        if(apiError) throw apiError;
        if(settingError) throw settingError;
        setApiAccounts(api?.accounts??[]);setApiVendors(api?.vendors??[]);setApiGlobalEnabled(Number(setting?.setting_value??0)===1);setRows([]);
      } else if (section === 'account') {
        setRows([]);
      } else {
        if (!isOwner) throw new Error('Only the RABTA owner can access the test-data reset.');
        const { data, error: e } = await supabase.rpc('rabta_admin_test_reset_preview');
        if (e) throw e; setResetPreview((data ?? {}) as ResetPreview); setResetResult(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [section, permissions, isOwner, opQuery]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active' || !pendingContactCheck) return;
      const pending = pendingContactCheck;
      setPendingContactCheck(null);
      const userId = String(pending.record.user_id ?? '');
      const isRider = pending.record._record_type === 'rider_verification';
      alertAr(pending.kind === 'whatsapp' ? 'WhatsApp check' : 'Local call check',
        'Did you complete and pass this contact check? Confirm only after speaking with the rider or vendor.',
        [{text:'Not completed / failed',style:'cancel'}, {text:'Yes, passed',onPress:()=>void (async()=>{
          const note=vendorReviewNotes[userId]||null;
          const result=isRider
            ? await supabase.rpc('rabta_admin_update_rider_contact_check',{p_user_id:userId,p_whatsapp_checked:pending.kind==='whatsapp'||Boolean(pending.record.whatsapp_contact_checked),p_call_checked:pending.kind==='call'||Boolean(pending.record.local_call_checked),p_note:note})
            : await supabase.rpc('rabta_admin_update_vendor_contact_check',{p_user_id:userId,p_whatsapp_checked:pending.kind==='whatsapp'||Boolean(pending.record.whatsapp_contact_checked),p_call_checked:pending.kind==='call'||Boolean(pending.record.local_call_checked),p_status:'pending',p_note:note});
          if(result.error)setError(result.error.message);else{setNotice((pending.kind==='whatsapp'?'WhatsApp':'Local call')+' check passed and acknowledged.');void load();}
        })()}]);
    });
    return () => subscription.remove();
  }, [pendingContactCheck, vendorReviewNotes]);

  const tabs: [Section, string][] = [['overview','Overview'],['operations','Operations'],['support','Customer care'],['finance','Finance'],['people','Riders & vendors'],['compliance','Compliance'],['automation','Automation'],['settings','Settings'],['staff','Staff & permissions'],['audit','Audit history']].filter(([id])=>id==='overview'?can('dashboard.view'):id==='operations'?can('orders.view')||can('tasks.manage'):id==='support'?can('support.view')||can('disputes.view'):id==='finance'?can('finance.view')||can('vendor_payments.view')||can('wallets.view')||can('payouts.view')||can('payment_accounts.view'):id==='people'?can('riders.view')||can('vendors.view'):id==='compliance'?can('incidents.view')||can('disputes.view')||can('riders.verify')||can('vendors.view'):id==='automation'?can('dashboard.view'):id==='settings'?can('settings.view')||can('settings.manage')||can('pricing.view')||can('pricing.manage'):id==='staff'?can('staff.view'):can('audit.view')) as [Section,string][];
  if (isOwner) { tabs.push(['api','Vendor API']); tabs.push(['reset', 'Test reset']); }
  tabs.push(['account', 'Account']);
  const primaryTabs = tabs.filter(([id]) => ['overview','operations','people','finance'].includes(id));
  const moreTabs = tabs.filter(([id]) => !['overview','operations','people','finance'].includes(id));
  const moreActive = moreTabs.some(([id]) => section === id);

  async function setGlobalApi(enabled:boolean){setApiBusy(true);setError('');setNotice('');try{const {error:e}=await supabase.rpc('rabta_owner_set_vendor_api_global_enabled',{p_enabled:enabled});if(e)throw e;setApiGlobalEnabled(enabled);setNotice(enabled?'Vendor API enabled globally.':'Vendor API disabled globally.');}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setApiBusy(false);}}
  async function updateApiAccount(vendorId:string,status:'active'|'suspended'|'revoked',expectedStatus?:string){setApiBusy(true);setError('');setNotice('');try{const {data,error:e}=await supabase.functions.invoke('vendor-api',{body:{action:'admin_set_status',vendor_user_id:vendorId,status,expected_status:expectedStatus}});if(e||data?.error){let m=data?.error?.message as string|undefined;try{const b=await (e as any)?.context?.json?.();m=b?.error?.message??m;}catch{}throw new Error(m??(e as Error)?.message??'Unable to update API account.');}setNotice('Vendor API account '+status+'. The vendor was notified.');void load();}catch(e){setError(e instanceof Error?e.message:String(e));void load();}finally{setApiBusy(false);}}

  async function executeReset() {
    if (!isOwner || confirmation.trim() !== RESET_PHRASE) return;
    setResetBusy(true);
    setError('');
    try {
      const { data, error: e } = await supabase.functions.invoke('owner-environment-reset', { body: { confirmation: RESET_PHRASE } });
      if (e || data?.error) throw e ?? new Error(data?.error ?? 'Environment reset failed.');
      setResetResult((data ?? {}) as ResetResult);
      setConfirmation('');
      setResetPreview(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setResetBusy(false);
    }
  }

  function confirmReset() {
    alertAr(
      'Final confirmation required',
      'This permanently removes all non-Owner Auth accounts, Vendor and Rider profiles, orders, financial records, operations, compliance records, automation history and private rider documents. Complete admin/security audit history will be preserved, along with the active Platform Owner login and role, admin role definitions, platform settings, payment accounts, pricing and payout configuration, and rider help content. Continue only if this is the intended fresh start.',
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Continue with reset', style: 'destructive', onPress: () => { void executeReset(); } }],
    );
  }

  return (
    <View style={st.root}>
      <View style={st.header}>
        <View><Text style={st.brand}>RABTA</Text><Text style={st.sub}>ADMINISTRATION</Text></View>
        <AccountPreferences />
      </View>
      <ScrollView contentContainerStyle={st.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}>
        <Text style={st.title}>{section === 'overview' ? 'Platform overview' : section === 'operations' ? 'Delivery operations' : section === 'people' ? 'Riders and vendors' : section === 'support' ? 'Customer care' : section === 'finance' ? 'Finance' : section === 'compliance' ? 'Compliance and safety' : section === 'automation' ? 'Automation Centre' : section === 'settings' ? 'System settings' : section === 'staff' ? 'Staff and permissions'  : section === 'audit' ? 'Audit history' : section === 'account' ? 'Account' : 'Reset test environment'}</Text>
        <Text style={st.copy}>{section === 'reset' ? 'Owner-only maintenance. Review the exact record counts before confirming any deletion.' : 'Access is restricted by your assigned administrator permissions.'}</Text>
        {!loading && error ? <Text style={st.error}>{error}</Text> : !loading && notice ? <Text style={st.notice}>{notice}</Text> : null}
        {!loading && !error && section === 'overview' && <View style={st.grid}>{metrics.map(m => {          const key = m.metric_key;
          const target: Section | null = key.includes('order') || key.includes('task') ? ((can('orders.view') || can('tasks.manage')) ? 'operations' : null)
            : key.includes('rider') || key.includes('vendor') ? ((can('riders.view') || can('vendors.view')) ? 'people' : null)
            : key.includes('support') || key.includes('dispute') ? ((can('support.view') || can('disputes.view')) ? 'support' : null)
            : key.includes('payment') || key.includes('wallet') || key.includes('payout') ? ((can('finance.view') || can('vendor_payments.view') || can('wallets.view') || can('payouts.view') || can('payment_accounts.view')) ? 'finance' : null)
            : key.includes('incident') || key.includes('compliance') ? ((can('incidents.view') || can('disputes.view')) ? 'compliance' : null) : null;
          const label = labels[key] ?? key.replaceAll('_', ' ');
          return <Pressable key={key} accessibilityRole={target ? 'button' : undefined} accessibilityLabel={target ? label + ', open ' + target : label} disabled={!target} onPress={() => { if (target) setSection(target); }} style={[st.metric, !target && st.metricStatic]}>
            <Text style={st.metricValue}>{Number(m.metric_value).toLocaleString()}</Text><Text style={st.metricLabel}>{label}</Text>
            {target ? <Text style={st.metricHint}>Open workspace →</Text> : null}
          </Pressable>;
        })}</View>}
        {section === 'operations' && (
          <View style={st.card}>
            <TextInput value={opInput} onChangeText={setOpInput} onSubmitEditing={() => setOpQuery(opInput)} placeholder="Search RBT-… or vendor reference" autoCapitalize="characters" style={st.input} />
            <View style={st.actions}>
              <Pressable style={st.smallButton} onPress={() => setOpQuery(opInput)}><Text style={st.secondaryText}>Search</Text></Pressable>
              {opQuery ? <Pressable style={st.smallButton} onPress={() => { setOpInput(''); setOpQuery(''); }}><Text style={st.secondaryText}>Clear</Text></Pressable> : null}
            </View>
          </View>
        )}
        {!loading && !error && section === 'operations' && (rows.length === 0 ? <Text style={st.empty}>No records returned.</Text> : rows.map((r, i) => <View key={String(r.order_id ?? r.id ?? r.user_id ?? i)} style={st.card}><Text style={st.rowTitle}>{String(r.order_number ?? r.full_name ?? r.business_name ?? r.name ?? 'RABTA record')}{r.vendor_order_number ? ` · ${String(r.vendor_order_number)}` : ''}{r.is_bulk ? ' · Bulk' : ''}</Text><Text style={st.copy}>Status: {String(r.status ?? '—')} · Vendor: {String(r.vendor_name ?? '—')}</Text><Text style={st.copy}>Rider: {String(r.rider_name ?? 'Unassigned')}{r.rider_status ? ` · Task: ${String(r.rider_status)}` : ''}</Text><Text style={st.copy}>Customer: {String(r.customer_name ?? '—')} · Scheduled: {String(r.scheduled_date ?? '—')}</Text></View>))}
        {!loading && !error && section === 'people' && can('riders.view') && <View style={st.card}>
          <Text style={st.rowTitle}>Rider live location & activity</Text>
          <Text style={st.copy}>Latest consent-based Rider location and Google Activity Recognition status. Location updates are visible while tracking is enabled.</Text>
          {trackingRows.length ? trackingRows.map((r, i) => {
            const seen = r.last_seen_at ? formatDateTime(String(r.last_seen_at), getCurrentLanguage()) : 'No tracking data yet';
            const lastSeenMs = r.last_seen_at ? new Date(String(r.last_seen_at)).getTime() : 0;
            const ageMs = lastSeenMs > 0 ? Math.max(0, Date.now() - lastSeenMs) : null;
            const ageMinutes = ageMs !== null ? Math.floor(ageMs / 60000) : null;
            const hasGpsFix = r.lat != null && r.lng != null && ageMs !== null;
            const gpsStatus = !r.tracking_enabled
              ? 'Tracking is disabled'
              : !hasGpsFix
                ? 'Waiting for first GPS fix'
                : ageMs > 15 * 60 * 1000
                  ? 'GPS update stale (over 15 minutes)'
                  : ageMs > 5 * 60 * 1000
                    ? 'GPS update delayed (5–15 minutes)'
                    : 'GPS is current';
            const coordinates = r.lat != null && r.lng != null ? Number(r.lat).toFixed(5) + ', ' + Number(r.lng).toFixed(5) : 'Location unavailable';
            const activity = String(r.activity_type ?? 'unknown').replaceAll('_', ' ');
            const status = r.tracking_enabled ? 'Tracking enabled' : 'Tracking disabled';
            return <View key={String(r.user_id ?? i)} style={st.complianceCard}>
              <View style={st.complianceDetails}>
                <Text style={st.rowTitle}>{String(r.full_name ?? 'Rider')}</Text>
                <Text style={st.copy}>{status} · {String(r.verification_status ?? 'unverified')}</Text>
                <Text style={st.copy}>GPS status: {gpsStatus}</Text>
                {ageMinutes !== null ? <Text style={st.copy}>Last GPS fix age: {ageMinutes} minutes</Text> : null}
                <Text style={st.copy}>Activity: {activity}{r.activity_confidence ? ' · ' + String(r.activity_confidence) + ' confidence' : ''}</Text>
                <Text style={st.copy}>Location: {coordinates}{r.accuracy_m != null ? ' · ±' + Math.round(Number(r.accuracy_m)) + ' m' : ''}</Text>
                <Text style={st.copy}>Last update: {seen}{r.source ? ' · ' + String(r.source) : ''}</Text>
                <Text style={st.copy}>Activity status is separate from GPS freshness; do not infer movement from an old fix.</Text>
                <Text style={st.copy}>Active task: {String(r.active_task_status ?? 'No active task').replaceAll('_',' ')}</Text>
              </View>
            </View>;
          }) : <Text style={st.empty}>No Rider tracking reports have been received yet.</Text>}
        </View>}
        {!loading && !error && section === 'people' && (rows.length === 0 ? <Text style={st.empty}>No records returned.</Text> : rows.map((r, i) => <View key={String(r.id ?? r.user_id ?? i)} style={st.card}><Text style={st.rowTitle}>{String(r.full_name ?? r.business_name ?? r.name ?? 'RABTA account')}</Text><Text style={st.copy}>{Object.entries(r).filter(([k, v]) => !['id', 'user_id', 'order_number', 'full_name', 'business_name', 'name'].includes(k) && v !== null && typeof v !== 'object').slice(0, 5).map(([k, v]) => k.replaceAll('_', ' ') + ': ' + String(v)).join(' · ')}</Text></View>))}
        {!loading && !error && ['support','finance','compliance','automation','staff','audit','settings'].includes(section) && <View>
          {section==='support' && (can('orders.view')||can('disputes.view')) && <CancelledOrdersPanel st={st} canManage={can('disputes.manage')||can('orders.manage')}/>}
          {section==='support' && can('support.manage') && <View style={st.card}><Text style={st.rowTitle}>Create customer-care case</Text>
            <TextInput value={newCase.subject} onChangeText={v=>setNewCase(p=>({...p,subject:v}))} placeholder="Case subject" style={st.input}/>
            <TextInput value={newCase.description} onChangeText={v=>setNewCase(p=>({...p,description:v}))} placeholder="Case description" style={st.input}/>
            <Pressable style={st.secondaryButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_upsert_support_case',{p_case_id:null,p_category:newCase.category,p_priority:newCase.priority,p_subject:newCase.subject,p_description:newCase.description,p_order_id:null,p_vendor_user_id:null,p_rider_user_id:null,p_assigned_to:null});if(e)setError(e.message);else{setNotice('Support case created.');void load()}})()}><Text style={st.secondaryText}>Create case</Text></Pressable></View>}
          {String(section)==='compliance' && can('incidents.manage') && <View style={st.card}><Text style={st.rowTitle}>Record safety incident</Text><TextInput value={newIncident.description} onChangeText={v=>setNewIncident(p=>({...p,description:v}))} placeholder="Incident description" style={st.input}/><Pressable style={st.secondaryButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_create_incident',{p_category:newIncident.category,p_severity:newIncident.severity,p_description:newIncident.description});if(e)setError(e.message);else{setNotice('Incident recorded.');void load()}})()}><Text style={st.secondaryText}>Record incident</Text></Pressable></View>}
          {section==='staff' && can('staff.manage') && <View style={st.card}><Text style={st.rowTitle}>Assign existing Auth user</Text>
            <TextInput value={newStaff.user_id} onChangeText={v=>setNewStaff(p=>({...p,user_id:v}))} placeholder="Auth user UUID" style={st.input}/>
            <TextInput value={newStaff.full_name} onChangeText={v=>setNewStaff(p=>({...p,full_name:v}))} placeholder="Staff full name" style={st.input}/>
            <TextInput value={newStaff.role_key} onChangeText={v=>setNewStaff(p=>({...p,role_key:v}))} placeholder="Department role" style={st.input}/>
            <Pressable style={st.secondaryButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_assign_existing_staff',{p_user_id:newStaff.user_id,p_full_name:newStaff.full_name,p_role_key:newStaff.role_key,p_is_active:true});if(e)setError(e.message);else{setNotice('Staff role assigned.');void load()}})()}><Text style={st.secondaryText}>Assign staff role</Text></Pressable></View>}
          {section==='settings' && <View>
            <View style={st.card}><Text style={st.rowTitle}>Delivery handling allowances</Text>{(['pickup_handling_minutes','customer_handover_minutes'] as const).map(k=><View key={k}><Text style={st.previewLabel}>{k.replaceAll('_',' ')}</Text><TextInput value={settingValues[k]} onChangeText={v=>setSettingValues(p=>({...p,[k]:v}))} keyboardType="numeric" style={st.input}/><Pressable disabled={!can('settings.manage')} style={st.secondaryButton} onPress={()=>void (async()=>{const n=Number(settingValues[k]);if(!Number.isInteger(n)||n<0||n>60){setError('Enter a whole number from 0 to 60.');return;}const {error:e}=await supabase.rpc('rabta_admin_update_setting',{p_key:k,p_value:n});if(e)setError(e.message);else setNotice(k+' updated and audited.')})()}><Text style={st.secondaryText}>Save setting</Text></Pressable></View>)}</View>
            <View style={st.card}>
              <Text style={st.rowTitle}>Rider location verification</Text>
              <Text style={st.copy}>These controls apply to GPS checks before pickup, delivery and return. Geofence radius: 25–500 metres. Maximum accepted GPS accuracy: 5–300 metres. Every change is audited.</Text>
              {([
                ['rider_pickup_geofence_m','Pickup geofence (metres)',25,500],
                ['rider_delivery_geofence_m','Delivery geofence (metres)',25,500],
                ['rider_location_max_accuracy_m','Maximum GPS accuracy (metres)',5,300],
              ] as const).map(([k,label,min,max])=><View key={k}>
                <Text style={st.previewLabel}>{label}</Text>
                <TextInput value={settingValues[k]} onChangeText={v=>setSettingValues(p=>({...p,[k]:v}))} keyboardType="numeric" style={st.input}/>
                <Pressable disabled={!can('settings.manage')} style={st.secondaryButton} onPress={()=>void (async()=>{
                  const n=Number(settingValues[k]);
                  if(!Number.isInteger(n)||n<min||n>max){setError(label+' must be a whole number from '+min+' to '+max+'.');return;}
                  const {error:e}=await supabase.rpc('rabta_admin_update_setting',{p_key:k,p_value:n});
                  if(e)setError(e.message);else setNotice(label+' updated and audited.');
                })()}><Text style={st.secondaryText}>Save {label}</Text></Pressable>
              </View>)}
            </View>
            <View style={st.card}><Text style={st.rowTitle}>Global support contact</Text><Text style={st.copy}>These contact details and guidance messages are shared from the central platform settings across RABTA apps. Leave a channel blank to hide it from users.</Text>
              {([
                ['support_whatsapp','Support WhatsApp (international digits only)'],
                ['support_email','Support email'],
                ['support_message_en','Support introduction (English)'],
                ['support_message_ar','Support introduction (Arabic)'],
                ['support_hours_en','Support availability (English)'],
                ['support_hours_ar','Support availability (Arabic)'],
              ] as const).map(([k,label])=><View key={k}><Text style={st.previewLabel}>{label}</Text><TextInput value={supportValues[k]} onChangeText={v=>setSupportValues(p=>({...p,[k]:v}))} style={st.input} multiline={k.includes('message')||k.includes('hours')} autoCapitalize={k==='support_email'?'none':'sentences'}/><Pressable disabled={!can('settings.manage')} style={st.secondaryButton} onPress={()=>void (async()=>{const value=supportValues[k].trim();const {error:e}=await supabase.rpc('rabta_admin_update_setting',{p_key:k,p_value:value});if(e)setError(e.message);else setNotice(label+' saved for all RABTA apps.')})()}><Text style={st.secondaryText}>Save {label}</Text></Pressable></View>)}
            </View>
          </View>}
          {section==='finance' && can('payment_accounts.manage') && <View style={st.card}><Text style={st.rowTitle}>RABTA receiving account</Text>{(['label','holder','bank','iban','wamd','instructions'] as const).map(k=><TextInput key={k} value={paymentAccount[k]} onChangeText={v=>setPaymentAccount(p=>({...p,[k]:v}))} placeholder={k.replaceAll('_',' ')} style={st.input}/>)}<Pressable style={st.secondaryButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_save_payment_account',{p_account_label:paymentAccount.label,p_account_holder_name:paymentAccount.holder,p_bank_name:paymentAccount.bank,p_iban:paymentAccount.iban,p_wamd_number:paymentAccount.wamd,p_payment_instructions:paymentAccount.instructions,p_is_active:true});if(e)setError(e.message);else setNotice('Receiving account saved.')})()}><Text style={st.secondaryText}>Save receiving account</Text></Pressable></View>}
          {rows.length===0?<Text style={st.empty}>No records returned.</Text>:rows.map((r,i)=>String(section)==='compliance'?renderComplianceRecord(r,i):<View key={String(r.id??r.order_id??r.user_id??i)} style={st.card}><Text style={st.rowTitle}>{String(r.order_number??r.case_number??r.full_name??r.business_name??r.title??r.event_type??r.setting_key??r.account_label??r.id??'RABTA record')}</Text><Text style={st.copy}>{Object.entries(r).filter(([k,v])=>!['id','user_id','order_id'].includes(k)&&!k.toLowerCase().includes('path')&&v!==null&&typeof v!=='object').slice(0,8).map(([k,v])=>k.replaceAll('_',' ')+': '+String(v)).join(' · ')}</Text>
            {section==='support'&&can('support.manage')&&r.id?(r.subject==='Rider customer address change request'?<View style={st.actions}>
              <Text style={st.copy}>Address change distance and approval tier are included in the case details. Select one explicit decision.</Text>
              <Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_review_delivery_change',{p_case_id:String(r.id),p_decision:'approve_new_address',p_note:'Customer Care approved the proposed delivery address.'});if(e)setError(e.message);else{setNotice('New delivery address approved.');void load()}})()}><Text style={st.secondaryText}>Approve new address</Text></Pressable>
              <Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_review_delivery_change',{p_case_id:String(r.id),p_decision:'authorize_return',p_note:'Customer Care authorized return to vendor.'});if(e)setError(e.message);else{setNotice('Return authorized. Rider must return package to vendor.');void load()}})()}><Text style={st.secondaryText}>Authorize return</Text></Pressable>
              <Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_review_delivery_change',{p_case_id:String(r.id),p_decision:'reject',p_note:'Customer Care rejected the address change request.'});if(e)setError(e.message);else{setNotice('Address change request rejected.');void load()}})()}><Text style={st.secondaryText}>Reject request</Text></Pressable>
            </View>:r.subject==='Rider location verification requires Customer Care'?<View style={st.actions}>
              <Text style={st.copy}>The rider is paused. Authorize only this one critical action after reviewing the GPS failure evidence.</Text>
              <Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_review_location_exception',{p_case_id:String(r.id),p_decision:'authorize_once',p_note:'Customer Care authorized one critical action without GPS verification.'});if(e)setError(e.message);else{setNotice('One-time location exception authorized.');void load()}})()}><Text style={st.secondaryText}>Authorize one-time action</Text></Pressable>
              <Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_review_location_exception',{p_case_id:String(r.id),p_decision:'reject',p_note:'Customer Care rejected the location exception.'});if(e)setError(e.message);else{setNotice('Location exception rejected.');void load()}})()}><Text style={st.secondaryText}>Reject exception</Text></Pressable>
            </View>:r.subject==='Rider return request requires Customer Care'?<View style={st.actions}>
              <Text style={st.copy}>Review the rider's reason and contact-attempt evidence before deciding. A return still requires the rider to reach the vendor geofence.</Text>
              <Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_review_return_request',{p_case_id:String(r.id),p_decision:'authorize_return',p_note:'Customer Care authorized return to vendor.'});if(e)setError(e.message);else{setNotice('Return authorized. Rider must return package to vendor.');void load()}})()}><Text style={st.secondaryText}>Authorize return</Text></Pressable>
              <Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_review_return_request',{p_case_id:String(r.id),p_decision:'reject',p_note:'Customer Care rejected return request.'});if(e)setError(e.message);else{setNotice('Return request rejected.');void load()}})()}><Text style={st.secondaryText}>Reject return</Text></Pressable>
            </View>:<View style={st.actions}><Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_update_support_case',{p_case_id:String(r.id),p_status:'in_progress',p_resolution_note:null});if(e)setError(e.message);else{setNotice('Case started.');void load()}})()}><Text style={st.secondaryText}>Start</Text></Pressable><Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_update_support_case',{p_case_id:String(r.id),p_status:'resolved',p_resolution_note:reviewNote||null});if(e)setError(e.message);else{setNotice('Case resolved.');void load()}})()}><Text style={st.secondaryText}>Resolve</Text></Pressable></View>):null}
            {String(section)==='compliance'&&r._record_type==='rider_verification'?<View style={st.actions}>
              <Pressable style={st.smallButton} onPress={()=>void openRiderDocument(r.civil_id_front_path)}><Text style={st.secondaryText}>View Civil ID front</Text></Pressable>
              <Pressable style={st.smallButton} onPress={()=>void openRiderDocument(r.civil_id_back_path)}><Text style={st.secondaryText}>View Civil ID back</Text></Pressable>
              <Text style={st.copy}>Civil ID: {String(r.civil_id_number??'Not provided')} · WhatsApp: {String(r.whatsapp_mobile??'Not provided')}</Text>
            </View>:null}
            {String(section)==='compliance'&&r._record_type==='rider_verification'&&can('riders.verify')&&String(r.verification_status)==='submitted'?<View style={st.actions}><Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_review_rider_verification',{p_user_id:String(r.user_id),p_decision:'approved',p_note:null});if(e)setError(e.message);else{setNotice('Rider approved.');void load()}})()}><Text style={st.secondaryText}>Approve rider</Text></Pressable><Pressable style={st.smallButton} onPress={()=>{if(!reviewNote.trim()){setError('Enter a review note first.');return;}void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_review_rider_verification',{p_user_id:String(r.user_id),p_decision:'request_resubmission',p_note:reviewNote});if(e)setError(e.message);else{setNotice('Resubmission requested.');setReviewNote('');void load()}})()}}><Text style={st.secondaryText}>Request resubmission</Text></Pressable><Pressable style={st.smallButton} onPress={()=>{if(!reviewNote.trim()){setError('Enter a rejection reason first.');return;}void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_review_rider_verification',{p_user_id:String(r.user_id),p_decision:'rejected',p_note:reviewNote});if(e)setError(e.message);else{setNotice('Rider verification rejected.');setReviewNote('');void load()}})()}}><Text style={st.secondaryText}>Reject</Text></Pressable></View>:null}
            {String(section)==='compliance'&&r._record_type==='vendor_verification'&&can('vendors.manage')?<View style={st.actions}>
              <Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_update_vendor_contact_check',{p_user_id:String(r.user_id),p_whatsapp_checked:true,p_call_checked:Boolean(r.local_call_checked),p_status:'pending',p_note:vendorReviewNotes[String(r.user_id)]||null});if(e)setError(e.message);else{setNotice('WhatsApp contact check saved.');void load()}})()}><Text style={st.secondaryText}>{r.whatsapp_contact_checked?'WhatsApp checked':'Mark WhatsApp checked'}</Text></Pressable>
              <Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_update_vendor_contact_check',{p_user_id:String(r.user_id),p_whatsapp_checked:Boolean(r.whatsapp_contact_checked),p_call_checked:true,p_status:'pending',p_note:vendorReviewNotes[String(r.user_id)]||null});if(e)setError(e.message);else{setNotice('Local call check saved.');void load()}})()}><Text style={st.secondaryText}>{r.local_call_checked?'Local call checked':'Mark local call checked'}</Text></Pressable>
              <Pressable disabled={!r.whatsapp_contact_checked||!r.local_call_checked} style={[st.smallButton,(!r.whatsapp_contact_checked||!r.local_call_checked)&&st.disabled]} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_update_vendor_contact_check',{p_user_id:String(r.user_id),p_whatsapp_checked:true,p_call_checked:true,p_status:'verified',p_note:vendorReviewNotes[String(r.user_id)]||null});if(e)setError(e.message);else{setNotice('Vendor contact verified.');void load()}})()} ><Text style={st.secondaryText}>Verify vendor contact</Text></Pressable>
              <TextInput value={vendorReviewNotes[String(r.user_id)]??''} onChangeText={v=>setVendorReviewNotes(p=>({...p,[String(r.user_id)]:v}))} placeholder="Review note / reason for update request" style={st.input}/>
              <Pressable style={st.smallButton} onPress={()=>{const note=vendorReviewNotes[String(r.user_id)]?.trim();if(!note){setError('Enter a note before requesting an update.');return;}void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_update_vendor_contact_check',{p_user_id:String(r.user_id),p_whatsapp_checked:Boolean(r.whatsapp_contact_checked),p_call_checked:Boolean(r.local_call_checked),p_status:'update_requested',p_note:note});if(e)setError(e.message);else{setNotice('Vendor update requested.');void load()}})()}}><Text style={st.secondaryText}>Request update</Text></Pressable>
            </View>:null}
            {String(section)==='compliance'&&r._record_type==='incident'&&can('incidents.manage')&&r.id?<View style={st.actions}><Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_update_incident',{p_incident_id:String(r.id),p_status:'investigating',p_outcome_note:null,p_assigned_to:null});if(e)setError(e.message);else{setNotice('Incident investigation started.');void load()}})()}><Text style={st.secondaryText}>Investigate</Text></Pressable><Pressable style={st.smallButton} onPress={()=>void (async()=>{const {error:e}=await supabase.rpc('rabta_admin_update_incident',{p_incident_id:String(r.id),p_status:'resolved',p_outcome_note:reviewNote||null,p_assigned_to:null});if(e)setError(e.message);else{setNotice('Incident resolved.');void load()}})()}><Text style={st.secondaryText}>Resolve</Text></Pressable></View>:null}
          </View>)}
        </View>}

        {!loading && !error && section === 'api' && <View>
          <View style={st.card}><Text style={st.rowTitle}>{isRTL?'إعدادات واجهة المتاجر':'Vendor API global settings'}</Text><Text style={st.copy}>{isRTL?'التحكم العام في تكامل المتاجر الإلكترونية':'Owner-only global control for e-commerce API credentials and access.'}</Text><Text style={st.copy}>{apiGlobalEnabled?(isRTL?'الحالة: مفعّل':'Status: Enabled'):(isRTL?'الحالة: متوقف':'Status: Disabled')}</Text><Pressable disabled={apiBusy} onPress={()=>void setGlobalApi(!apiGlobalEnabled)} style={[st.secondaryButton,apiBusy&&st.disabled]}><Text style={st.secondaryText}>{apiBusy?'Saving…':apiGlobalEnabled?'Disable Vendor API':'Enable Vendor API'}</Text></Pressable></View>
          <View style={st.card}><Text style={st.rowTitle}>{isRTL?'طلبات تكامل المتاجر':'Vendor API applications'}</Text>{apiAccounts.length?apiAccounts.map(a=>{const v=apiVendors.find(x=>x.user_id===a.vendor_user_id);return <View key={a.vendor_user_id} style={{paddingVertical:12,borderBottomWidth:1,borderBottomColor:isDark?'#34483D':'#E1E7E1'}}><Text style={st.rowTitle}>{v?.business_name??v?.vendor_number??String(a.vendor_user_id).slice(0,8)}</Text><Text style={st.copy}>Status: {a.status}</Text><View style={st.actions}>{(a.status==='pending'||a.status==='suspended')&&<Pressable disabled={apiBusy} style={st.smallButton} onPress={()=>void updateApiAccount(a.vendor_user_id,'active',a.status)}><Text style={st.secondaryText}>{a.status==='suspended'?(isRTL?'إعادة التفعيل':'Reactivate'):(isRTL?'موافقة':'Approve')}</Text></Pressable>}{a.status==='active'&&<Pressable disabled={apiBusy} style={st.smallButton} onPress={()=>void updateApiAccount(a.vendor_user_id,'suspended',a.status)}><Text style={st.secondaryText}>Suspend</Text></Pressable>}{a.status!=='revoked'?<Pressable disabled={apiBusy} style={st.smallButton} onPress={()=>Alert.alert(isRTL?'إلغاء دائم':'Revoke permanently',isRTL?'لا يمكن التراجع عن الإلغاء. هل تريد المتابعة؟':'Revoking cannot be undone. Continue?',[{text:isRTL?'إلغاء':'Cancel',style:'cancel'},{text:isRTL?'إلغاء التكامل':'Revoke',style:'destructive',onPress:()=>void updateApiAccount(a.vendor_user_id,'revoked',a.status)}])}><Text style={st.secondaryText}>{isRTL?'إلغاء دائم':'Revoke'}</Text></Pressable>:<Text style={st.copy}>{isRTL?'ملغى نهائياً':'Permanently revoked'}</Text>}</View></View>;}):<Text style={st.copy}>No Vendor API applications yet.</Text>}</View>
          <Text style={st.copy}>{isRTL?'تنبيه: استقبال طلبات API وإرسال إشعارات الويب ما زالا قيد التجهيز.':'API order intake and signed webhook delivery are still staged and must not be treated as live.'}</Text>
        </View>}
        {!loading && !error && section === 'account' && <View style={st.card}><Text style={st.rowTitle}>Administrator account</Text><Text style={st.copy}>Your administrator access is protected by your assigned role and permissions.</Text>
<Pressable onPress={onSignOut} style={st.dangerButton}><Text style={st.dangerText}>Sign out</Text></Pressable></View>}
        {!loading && !error && section === 'reset' && resetResult && <View style={st.successCard}><Text style={st.rowTitle}>Fresh environment reset completed</Text><Text style={st.copy}>Non-owner Auth accounts deleted: {resetResult.auth_users_removed ?? 0}</Text><Text style={st.copy}>Private rider documents deleted: {resetResult.private_documents_removed ?? 0}</Text><Text style={st.copy}>Database records removed: {JSON.stringify(resetResult.database?.financial_and_operational_records_removed ?? {})}</Text><Text style={st.copy}>Audit history preserved: {String(resetResult.database?.audit_history_preserved_count ?? 0)} entries</Text><Text style={st.copy}>Only the Platform Owner login and role remain. Platform settings, payment account configuration, pricing configuration, payout settings, admin roles and rider help content were preserved.</Text></View>}
        {!loading && !error && section === 'reset' && resetPreview && !resetResult && <View style={st.card}>
          <Text style={st.rowTitle}>Full reset preview — irreversible</Text>
          {([['Vendor profiles',resetPreview.vendor_profiles],['Rider profiles',resetPreview.rider_profiles],['Delivery orders',resetPreview.delivery_orders],['Delivery batches',resetPreview.delivery_batches],['Rider tasks',resetPreview.rider_tasks],['Rider address-change requests',resetPreview.rider_delivery_change_requests],['Rider location exceptions',resetPreview.rider_location_exceptions],['Rider return requests',resetPreview.rider_return_requests],['Vendor wallets',resetPreview.vendor_wallets],['Wallet transactions',resetPreview.vendor_wallet_transactions],['Vendor payment records',resetPreview.vendor_payments],['Rider earnings',resetPreview.rider_earnings],['Rider payouts',resetPreview.rider_payouts],['Private rider documents',resetPreview.rider_private_documents],['API accounts',resetPreview.api_accounts],['API credentials',resetPreview.api_credentials],['API ledger',resetPreview.api_ledger],['API top-ups',resetPreview.api_topups],['API webhooks',resetPreview.api_webhooks],['Audit history to remove',resetPreview.audit_history],['Audit history preserved',resetPreview.audit_history_preserved],['Automation history',resetPreview.automation_history],['Compliance incidents',resetPreview.compliance_incidents],['Support cases',resetPreview.support_cases],['Vendor status requests',resetPreview.vendor_status_requests],['Other Auth logins to delete',resetPreview.other_auth_identities_to_delete],['Other Admin staff to remove',resetPreview.admin_staff_to_remove]] as [string,number|undefined][]).map(([label,value])=><View key={label} style={st.previewRow}><Text style={st.previewLabel}>{label}</Text><Text style={st.previewValue}>{value??0}</Text></View>)}
          <Text style={st.warning}>The Platform Owner login and role will be preserved. All other Auth logins, vendor/rider accounts, orders, financial records, compliance/operations records, automation history and private rider documents will be deleted. Complete admin/security audit history will be preserved. Platform settings, payment receiving-account configuration, pricing/payout settings, admin roles and rider help content will remain.</Text>
          <Text style={st.confirmLabel}>Type this exact phrase to enable reset:</Text><Text style={st.phrase}>{RESET_PHRASE}</Text>
          <TextInput value={confirmation} onChangeText={setConfirmation} autoCapitalize="characters" autoCorrect={false} placeholder="Enter confirmation phrase" placeholderTextColor="#8B948E" style={st.input} />
          <Pressable disabled={resetBusy || confirmation.trim() !== RESET_PHRASE} onPress={confirmReset} style={[st.dangerButton, (resetBusy || confirmation.trim() !== RESET_PHRASE) && st.disabled]}><Text style={st.dangerText}>{resetBusy ? 'Resetting…' : 'Permanently reset test environment'}</Text></Pressable>
        </View>}
      </ScrollView>
      {moreOpen && <View style={st.moreMenu}>
        <Text style={st.moreHeading}>MORE WORKSPACES</Text>
        <View style={st.moreGrid}>
          {moreTabs.map(([id,label]) => <Pressable key={id} onPress={() => { setSection(id); setMoreOpen(false); }} style={st.moreItem}><Text style={[st.moreItemText,section===id&&st.activeText]}>{label}</Text></Pressable>)}
        </View>
      </View>}
      <View style={st.bottomTabs}>
        {primaryTabs.map(([id,label]) => { const glyph = id==='overview'?'▦':id==='operations'?'⇄':id==='people'?'♙':'◫'; return <Pressable key={id} accessibilityRole="tab" accessibilityLabel={label==='people'?'People':label} accessibilityState={{selected:section===id}} onPress={() => { setSection(id); setMoreOpen(false); }} style={st.bottomTab}><Text accessible={false} style={[st.tabIcon,section===id&&st.activeText]}>{glyph}</Text><Text numberOfLines={1} style={[st.tabText,section===id&&st.activeText]}>{label==='people'?'People':label}</Text>{section===id?<View style={st.bottomIndicator}/>:null}</Pressable>; })}
        <Pressable accessibilityRole="tab" accessibilityLabel="More workspaces" accessibilityState={{selected:moreActive}} onPress={() => setMoreOpen(v=>!v)} style={st.bottomTab}><Text accessible={false} style={[st.tabIcon,moreActive&&st.activeText]}>⋯</Text><Text style={[st.tabText,moreActive&&st.activeText]}>More</Text>{moreActive?<View style={st.bottomIndicator}/>:null}</Pressable>
      </View>
    </View>
  );
}

const createAdminStyles = (isDark: boolean, isRTL: boolean) => StyleSheet.create({
  root: { flex: 1, direction: isRTL ? 'rtl' : 'ltr', backgroundColor: isDark ? '#0D1712' : '#F4F6F3' },
  header: { backgroundColor: RABTA_COLORS.primary, paddingHorizontal: 22, paddingTop: 48, paddingBottom: 16, flexDirection: isRTL ? 'row-reverse' : 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { fontSize: 25, fontWeight: '900', letterSpacing: 3, color: '#fff' },
  sub: { fontSize: 10, fontWeight: '800', letterSpacing: 2, color: '#D5E8DD', marginTop: 3 },
  out: { borderWidth: 1, borderColor: '#78978C', borderRadius: 10, paddingHorizontal: 13, paddingVertical: 9 },
  outText: { color: '#fff', fontWeight: '700' },
  bottomTabs: { height: 68, backgroundColor: isDark ? '#1B2822' : '#fff', borderTopWidth: 1, borderColor: isDark ? '#34483D' : '#E1E7E1', elevation: 12, flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', paddingHorizontal: 5 },
  bottomTab: { flex: 1, minWidth: 0, paddingVertical: 5, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' },
  tabIcon: { fontSize: 18, lineHeight: 21, color: isDark ? '#AAB9AF' : '#66716B', fontWeight: '700', marginBottom: 1 },
  moreMenu: { position: 'absolute', left: 12, right: 12, bottom: 74, backgroundColor: isDark ? '#1B2822' : '#fff', borderRadius: 16, padding: 14, borderWidth: 1, borderColor: isDark ? '#34483D' : '#E1E7E1', elevation: 18, zIndex: 20 },
  moreHeading: { color: isDark ? '#AAB9AF' : '#66716B', fontSize: 10, fontWeight: '900', letterSpacing: 1.5, marginBottom: 8 },
  moreGrid: { flexDirection: isRTL ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8 },
  moreItem: { width: '48%', minHeight: 42, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 10, backgroundColor: isDark ? '#0D1712' : '#F4F6F3' },
  moreItemText: { color: isDark ? '#D6E2DA' : '#34423A', fontSize: 12, fontWeight: '700' },
  bottomIndicator: { width: 20, height: 3, borderRadius: 2, backgroundColor: RABTA_COLORS.primary, marginTop: 5 },
  tabText: { fontSize: 12, color: isDark ? '#AAB9AF' : '#66716B', fontWeight: '700' },
  activeText: { color: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary },
  content: { padding: 18, paddingBottom: 40, direction: isRTL ? 'rtl' : 'ltr' },
  title: { fontSize: 24, fontWeight: '900', color: isDark ? '#F1F5F2' : '#202824', textAlign: isRTL ? 'right' : 'left', writingDirection: isRTL ? 'rtl' : 'ltr' },
  copy: { fontSize: 12, color: isDark ? '#AAB9AF' : '#66716B', marginTop: 5, lineHeight: 18, textAlign: isRTL ? 'right' : 'left', writingDirection: isRTL ? 'rtl' : 'ltr' },
  grid: { flexDirection: isRTL ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 10, marginTop: 20 },
  metric: { width: '47%', flexGrow: 1, backgroundColor: isDark ? '#1B2822' : '#fff', borderRadius: 14, padding: 16, borderWidth: 1, borderColor: isDark ? '#34483D' : '#E1E7E1' },
  metricStatic: { opacity: 0.92 },
  metricHint: { color: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary, fontSize: 10, fontWeight: '800', marginTop: 6 },
  metricValue: { fontSize: 26, fontWeight: '900', color: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary },
  metricLabel: { fontSize: 12, color: isDark ? '#AAB9AF' : '#66716B', marginTop: 5, textTransform: 'capitalize', textAlign: isRTL ? 'right' : 'left' },
  complianceCard: { backgroundColor: isDark ? '#1B2822' : '#fff', borderWidth: 1, borderColor: isDark ? '#34483D' : '#E1E7E1', borderRadius: 12, marginBottom: 8, overflow: 'hidden' },
  complianceHeader: { paddingHorizontal: 13, paddingVertical: 12, flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center' },
  complianceDetails: { paddingHorizontal: 13, paddingBottom: 13, borderTopWidth: 1, borderTopColor: isDark ? '#34483D' : '#E1E7E1' },
  checkComplete: { backgroundColor: isDark ? '#20392B' : '#E3F2E7', borderColor: '#27834A' },  checkCompleteText: { color: isDark ? '#A6E2B6' : '#17613D' },
  card: { backgroundColor: isDark ? '#1B2822' : '#fff', borderRadius: 13, padding: 15, marginTop: 12, borderWidth: 1, borderColor: isDark ? '#34483D' : '#E1E7E1' },
  successCard: { backgroundColor: isDark ? '#20392B' : '#EAF4EC', borderRadius: 13, padding: 16, marginTop: 16, borderWidth: 1, borderColor: '#B7D7C0' },
  rowTitle: { fontSize: 15, fontWeight: '800', color: isDark ? '#F1F5F2' : '#202824', textAlign: isRTL ? 'right' : 'left', writingDirection: isRTL ? 'rtl' : 'ltr' },
  input: { backgroundColor: isDark ? '#111D17' : '#F8FAF8', borderWidth: 1, borderColor: isDark ? '#40564A' : '#CBD5CE', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, color: isDark ? '#F1F5F2' : '#202824', marginTop: 9, textAlign: isRTL ? 'right' : 'left', writingDirection: isRTL ? 'rtl' : 'ltr' },
  actions: { flexDirection: isRTL ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  smallButton: { borderWidth: 1, borderColor: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 9 },
  empty: { marginTop: 20, color: isDark ? '#AAB9AF' : '#66716B' },
  error: { marginTop: 20, color: '#B42318' },
  notice: { marginTop: 12, color: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary, fontWeight: '700' },
  previewRow: { flexDirection: isRTL ? 'row-reverse' : 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: isDark ? '#2C3D33' : '#EEF1ED' },
  previewLabel: { fontSize: 13, color: isDark ? '#B5C2B9' : '#56615A', flex: 1 },
  previewValue: { fontSize: 15, color: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary, fontWeight: '900' },
  warning: { fontSize: 12, lineHeight: 18, color: isDark ? '#E7B66D' : '#8A4B10', backgroundColor: isDark ? '#392D1B' : '#FFF4E5', padding: 12, borderRadius: 10, marginTop: 14 },
  secondaryButton: { alignItems: 'center', borderWidth: 1, borderColor: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary, borderRadius: 10, padding: 12, marginTop: 14 },
  secondaryText: { color: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary, fontWeight: '800' },
  confirmLabel: { fontSize: 12, color: isDark ? '#B5C2B9' : '#56615A', fontWeight: '700', marginTop: 18 },
  phrase: { fontSize: 12, color: isDark ? '#F1F5F2' : '#202824', fontWeight: '900', marginTop: 5 },
  dangerButton: { backgroundColor: '#A62929', borderRadius: 10, alignItems: 'center', padding: 14, marginTop: 12 },
  dangerText: { color: '#fff', fontWeight: '900' },
  disabled: { opacity: 0.45 },
});