import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import {
  ActivityIndicator, Alert, AppState, Linking, Pressable, RefreshControl, ScrollView,
  StyleSheet, Text as RNText, TextInput as RNTextInput, View, type AlertButton, type AlertOptions } from 'react-native';
import { supabase } from '../lib/supabase';
import { amountDue, newIdempotencyKey, quoteDeliveries } from '../lib/quote';
import { BULK_LABEL, bulkAggregate, canCancelOrder, canPayOrder, normStatus } from '../lib/orderStatus';
import { LEDGER_FILTERS, buildLedger, filterLedger, money as fmtKwd, orderMoney, paymentStatusLabel, returnRefundNote, visibleDetails, type LedgerFilter } from '../lib/vendorFinance';
import { apiStatusInfo, verificationInfo } from '../lib/vendorStatus';
import HeaderControls from '../components/HeaderControls';
import RabtaMap from '../components/RabtaMap';
import NativeRabtaOfferMap from '../components/NativeRabtaOfferMap';
import AddressAutocomplete, { type KuwaitAddressResult } from '../components/AddressAutocomplete';
import { getCurrentLanguage, useRabtaPreferences } from '../lib/preferences';
import { formatDateTime } from '../lib/format';
import { createArabicMatcher } from '../lib/arabicMatch';

// Vendor reference (PP-00001) first, RABTA reference (RBT-00001) second.
const batchNumber=(o:Order):string=>{const b:any=o.batch;const x=Array.isArray(b)?b[0]:b;return String(x?.batch_number??'');};
function vendorRef(o:{vendor_order_number?:string|null;vendor_serial?:number|null;order_number:string}){return o.vendor_order_number||(o.vendor_serial?'#'+String(o.vendor_serial).padStart(6,'0'):o.order_number);}

type Section = 'overview' | 'create' | 'orders' | 'alerts' | 'profile' | 'finance' | 'api';
type Order = {
  id: string; order_number: string; vendor_order_number?: string | null; vendor_serial: number | null; status: string;
  customer_name: string | null; customer_mobile: string | null; delivery_address: string | null;
  created_at: string; rabta_service_fee: number | null; payment_status: string | null; source_channel?: string | null; api_integration_vendor_user_id?: string | null; external_order_reference?: string | null;
  credit_applied: number | null; paid_at: string | null; schedule_type: string | null;
  scheduled_date: string | null; delivery_window_start: string | null; delivery_window_end: string | null;
  batch_id: string | null; batch?: { batch_number: string }[] | null;
};
type Profile = {
  vendor_number: string; business_name: string; mobile_number: string; business_category: string;
  location_address: string; location_area: string; location_block: string; location_street: string;
  location_building: string; pickup_instructions: string; account_status: string;
  location_lat: number | null; location_lng: number | null;
  contact_verification_status?: string | null; contact_verification_note?: string | null;
};
type BulkRow = { customer_name: string; customer_mobile: string; location_link: string; area: string; block: string; street: string; building: string; instructions: string; delivery_lat: number | null; delivery_lng: number | null };
type Notice = { id: string; title: string; body: string | null; created_at: string; read_at: string | null; link_section: string | null };
type Row = Record<string, unknown>;


const NATIVE_AR:Record<string,string>={
  'Search by RABTA or vendor reference':'ابحث برقم رابطة أو رقم التاجر','RABTA ref:':'رقم رابطة:',
  "Home": "الرئيسية",
  "New order": "طلب جديد",
  "Orders": "الطلبات",
  "Account": "الحساب",
  "API": "API",
  "YOUR BUSINESS": "نشاطك التجاري",
  "Business overview": "نظرة عامة على النشاط",
  "Your delivery requests, account status and finance at a glance.": "طلبات التوصيل وحالة الحساب والمالية في لمحة.",
  "Business verification": "توثيق النشاط",
  "Your profile verification can continue while you create delivery requests.": "يمكن متابعة توثيق ملف النشاط أثناء إنشاء طلبات التوصيل.",
  "Manage business profile": "إدارة ملف النشاط",
  "Available business credit": "الرصيد المتاح للنشاط",
  "Open wallet and payments": "فتح المحفظة والمدفوعات",
  "Create a delivery request": "إنشاء طلب توصيل",
  "Pickup is taken from your saved business address.": "سيتم الاستلام من عنوان نشاطك المحفوظ.",
  "Block": "قطعة",
  "Street": "شارع",
  "Building": "مبنى",
  "CUSTOMER DELIVERY PIN": "موقع تسليم العميل",
  "Delivery schedule": "جدول التوصيل",
  "My orders": "طلباتي",
  "Review delivery progress, payment and cancellation.": "تابع حالة التوصيل والدفع والإلغاء.",
  "All": "الكل",
  "Waiting": "قيد الانتظار",
  "On the way": "في الطريق",
  "Delivered": "تم التسليم",
  "Cancelled": "ملغي",
  "Cancel order": "إلغاء الطلب",
  "Notifications": "الإشعارات",
  "Updates about your account and deliveries.": "تحديثات حول حسابك وطلبات التوصيل.",
  "Business profile": "ملف النشاط التجاري",
  "Open wallet & payments": "فتح المحفظة والمدفوعات",
  "Verification:": "التوثيق:",
  "Business mobile / WhatsApp": "هاتف النشاط / واتساب",
  "Business category": "فئة النشاط",
  "Select business category": "اختر فئة النشاط",
  "Clothing/Fashion": "الملابس والأزياء",
  "Footwear": "الأحذية",
  "Beauty": "الجمال والعناية",
  "Books": "الكتب",
  "Food": "الطعام",
  "Other": "أخرى",
  "Search pickup address in Kuwait": "ابحث عن عنوان الاستلام في الكويت",
  "Pickup area": "منطقة الاستلام",
  "Pickup instructions": "تعليمات الاستلام",
  "RABTA Support": "دعم RABTA",
  "WhatsApp support": "دعم واتساب",
  "Email support": "الدعم عبر البريد الإلكتروني",
  "Sign out": "تسجيل الخروج",
  "Wallet": "المحفظة",
  "Available credit": "الرصيد المتاح",
  "Cancellation and refund credit is applied automatically to eligible delivery charges.": "يُستخدم رصيد الإلغاء والاسترداد تلقائياً لرسوم التوصيل المؤهلة.",
  "History": "السجل",
  "All activity": "كل الأنشطة",
  "Manual orders": "الطلبات اليدوية",
  "API orders": "طلبات API",
  "Cancellations & refunds": "الإلغاءات والمبالغ المستردة",
  "Payments": "المدفوعات",
  "Historical top-ups": "عمليات الشحن السابقة",
  "Tap any entry to see the order and financial details. Manual and API order activity appears here.": "اضغط على أي سجل لعرض تفاصيل الطلب والمعاملات. تظهر هنا الطلبات اليدوية وطلبات API.",
  "No order or financial history yet.": "لا يوجد سجل للطلبات أو المعاملات المالية بعد.",
  "Manual order": "طلب يدوي",
  "E-commerce API": "واجهة متجر إلكتروني",
  "Manual payment reference": "مرجع دفع يدوي",
  "Cancellation charge": "رسوم الإلغاء",
  "API Integration": "تكامل API",
  "Request API access": "طلب الوصول إلى API",
  "Billing status": "حالة الفوترة",
  "Not activated": "غير مفعّل",
  "API credentials": "بيانات اعتماد API",
  "Copy this key now. It will not be shown again.": "انسخ هذا المفتاح الآن، فلن يظهر مرة أخرى.",
  "Hide key": "إخفاء المفتاح",
  "Revoke": "إلغاء",
  "HTTPS endpoint": "عنوان HTTPS",
  "Webhook submitted for review.": "تم إرسال إشعار الويب للمراجعة.",
  "The Platform Owner has disabled Vendor API credentials globally.": "قام مالك المنصة بإيقاف بيانات اعتماد API للمتاجر عالمياً.",
  "No upfront API wallet top-up is required. RABTA will confirm the e-commerce checkout billing and insufficient-balance flow before enabling API order intake.": "لا يلزم شحن محفظة API مسبقاً. ستحدد RABTA آلية الفوترة عبر المتجر عند عدم كفاية الرصيد قبل تفعيل الطلبات.",
  "BUSINESS APP": "تطبيق الأعمال",
  "View orders →": "عرض الطلبات ←",
  "Delivery window": "فترة التوصيل",
  "Mark all as read": "تحديد الكل كمقروء",
  "No alerts yet.": "لا توجد إشعارات بعد.",
  "Request a rider": "طلب سائق",
  "Single delivery": "توصيل واحد",
  "Bulk delivery (2–7)": "طلبات متعددة (2–7)",
  "Customer name": "اسم العميل",
  "Customer mobile": "هاتف العميل",
  "Delivery area": "منطقة التوصيل",
  "Delivery instructions (optional)": "تعليمات التوصيل (اختياري)",
  "Instant": "فوري",
  "Same day": "في نفس اليوم",
  "Scheduled": "مجدول",
  "Submit delivery request": "إرسال طلب التوصيل",
  "Create delivery request": "إنشاء طلب توصيل",
  "No orders found for this filter.": "لا توجد طلبات لهذا المرشح.",
  "Manage your business details and delivery settings.": "إدارة بيانات نشاطك التجاري وإعدادات التوصيل.",
  "PIN YOUR EXACT PICKUP LOCATION": "حدد موقع الاستلام بدقة",
  "Use current GPS location": "استخدم موقع GPS الحالي",
  "Getting GPS location…": "جارٍ تحديد موقع GPS…",
  "Save business profile": "حفظ ملف النشاط التجاري",
  "Support contact details will appear here when configured by an authorized administrator.": "ستظهر بيانات الدعم هنا عند إعدادها من مسؤول مخوّل.",
  "Connect your e-commerce website to RABTA. API order intake is not yet activated.": "اربط متجرك الإلكتروني مع RABTA. لم يتم تفعيل استقبال طلبات API بعد.",  "Submit your request for Owner/Admin review.": "أرسل طلبك لمراجعة مالك المنصة والإدارة.",  "Integration status:": "حالة التكامل:",
  "Integration name": "اسم التكامل",
  "Generate API key": "إنشاء مفتاح API",
  "Order status webhooks": "إشعارات حالة الطلب",
  "Save webhook for review": "حفظ إشعار الويب للمراجعة",
  "Complete order payment": "إتمام دفع الطلب",
  "Payment remains pending until RABTA verifies the transfer.": "يبقى الدفع قيد الانتظار حتى تتحقق RABTA من التحويل.",
  "No upfront API wallet top-up is required. Checkout-based billing and insufficient-balance handling will be enabled only after the e-commerce payment integration is verified.": "لا يلزم شحن محفظة API مسبقاً. سيتم تفعيل الفوترة عبر المتجر ومعالجة عدم كفاية الرصيد بعد التحقق من تكامل الدفع الإلكتروني.",
  "A bulk batch must contain between 2 and 7 deliveries.": "يجب أن تحتوي الدفعة الجماعية على 2 إلى 7 توصيلات.",
  "A rider has accepted this order; a cancellation charge may apply.": "قبل سائق هذا الطلب؛ قد تُطبّق رسوم إلغاء.",
  "API access request submitted.": "تم إرسال طلب الوصول إلى API.",
  "API action failed.": "فشل إجراء API.",
  "API credential revoked.": "تم إلغاء بيانات اعتماد API.",
  "API key generated.": "تم إنشاء مفتاح API.",
  "Add another delivery": "إضافة توصيل آخر",
  "All orders": "كل الطلبات",
  "Amount": "المبلغ",
  "Area": "المنطقة",
  "Awaiting confirmation": "بانتظار التأكيد",
  "Back to Account": "العودة إلى الحساب",
  "Batch submission confirmation was incomplete. Check Orders before retrying.": "لم يكتمل تأكيد إرسال الدفعة. تحقق من الطلبات قبل إعادة المحاولة.",
  "Billing status: Not activated": "حالة الفوترة: غير مفعّلة",
  "Bulk request created. Available credit could not be applied automatically: ": "تم إنشاء الطلب الجماعي. تعذر تطبيق الرصيد المتاح تلقائيًا: ",
  "Bulk request sent · ": "تم إرسال الطلب الجماعي · ",
  "Bulk request was created, but its payment batch could not be loaded. Open Orders and retry payment.": "تم إنشاء الطلب الجماعي لكن تعذر تحميل دفعة السداد. افتح الطلبات وأعد محاولة الدفع.",
  "Bulk request was created, but its payment details could not be loaded. Open Orders and retry payment.": "تم إنشاء الطلب الجماعي لكن تعذر تحميل بيانات الدفع. افتح الطلبات وأعد محاولة الدفع.",
  "Business name": "اسم النشاط",
  "Business pickup": "الاستلام من النشاط",
  "Business profile saved. Verification status: ": "تم حفظ ملف النشاط. حالة التحقق: ",
  "Complete all required customer and delivery address fields.": "أكمل جميع حقول بيانات العميل وعنوان التوصيل المطلوبة.",
  "Complete all required details for delivery ": "أكمل جميع البيانات المطلوبة للتوصيل ",
  "Complete your business name, mobile number and pickup address.": "أكمل اسم النشاط ورقم الهاتف وعنوان الاستلام.",
  "Confirm cancellation": "تأكيد الإلغاء",
  "Contact RABTA if you need assistance with your business account, orders or payments.": "تواصل مع RABTA إذا احتجت إلى مساعدة بشأن حساب نشاطك أو الطلبات أو المدفوعات.",
  "Create bulk delivery batch": "إنشاء دفعة توصيل جماعية",
  "Customer": "العميل",
  "Customer delivery": "توصيل العميل",
  "Delivery date (YYYY-MM-DD)": "تاريخ التوصيل (YYYY-MM-DD)",
  "Delivery request created · ": "تم إنشاء طلب التوصيل · ",
  "Enter a cancellation reason of at least 5 characters.": "أدخل سبب إلغاء لا يقل عن 5 أحرف.",
  "Enter the payment amount and transaction reference.": "أدخل مبلغ الدفع ومرجع التحويل.",
  "Instant · ": "فوري · ",
  "Instructions (optional)": "تعليمات (اختياري)",
  "Keep order": "الإبقاء على الطلب",
  "My online store": "متجري الإلكتروني",
  "No exact map pin selected yet": "لم يتم اختيار موقع دقيق على الخريطة بعد",
  "No mobile": "لا يوجد رقم هاتف",
  "No rider has accepted it yet, so there may be no charge.": "لم يقبله أي سائق بعد، لذا قد لا تُطبّق رسوم.",
  "Optional: tap the map to pin the customer location": "اختياري: اضغط على الخريطة لتحديد موقع العميل",
  "Optional: tap to pin this delivery": "اختياري: اضغط لتحديد موقع هذا التوصيل",
  "Order": "الطلب",
  "Order cancelled. Refund: ": "تم إلغاء الطلب. المبلغ المسترد: ",
  "Order created. Credit application can be retried from the order list: ": "تم إنشاء الطلب. يمكنك إعادة تطبيق الرصيد من قائمة الطلبات: ",
  "Order payment covered by available credit.": "تم تغطية دفع الطلب بالرصيد المتاح.",
  "Pay / apply available credit": "الدفع / تطبيق الرصيد المتاح",
  "Pay later": "الدفع لاحقًا",
  "Payment details submitted. RABTA must verify the transfer before it is confirmed.": "تم إرسال بيانات الدفع. يجب أن تتحقق RABTA من التحويل قبل تأكيده.",
  "Pinned: ": "تم التحديد: ",
  "Please check that WhatsApp is installed.": "يرجى التأكد من تثبيت واتساب.",
  "Please check your email app.": "يرجى التحقق من تطبيق البريد الإلكتروني.",
  "Please sign in again.": "يرجى تسجيل الدخول مرة أخرى.",
  "RABTA Vendor Support": "دعم متاجر RABTA",
  "Reason (at least 5 characters)": "السبب (5 أحرف على الأقل)",
  "Remove": "إزالة",
  "Same day · ": "اليوم نفسه · ",
  "Save your business pickup address in Profile first.": "احفظ عنوان استلام نشاطك في الملف الشخصي أولًا.",
  "Saving…": "جارٍ الحفظ…",
  "Scheduled delivery must use a future Kuwait date.": "يجب أن يكون تاريخ التوصيل المجدول في المستقبل بتوقيت الكويت.",
  "Search customer address in Kuwait": "ابحث عن عنوان العميل في الكويت",
  "Search delivery address in Kuwait": "ابحث عن عنوان التوصيل في الكويت",
  "Select a delivery date.": "اختر تاريخ التوصيل.",
  "Select a valid business category.": "اختر فئة نشاط صالحة.",
  "Select a valid delivery window.": "اختر فترة توصيل صالحة.",
  "Send payment details": "إرسال بيانات الدفع",
  "Submitting…": "جارٍ الإرسال…",
  "Tap the map to place or adjust your business pickup pin. Save your profile to keep the coordinates.": "اضغط على الخريطة لتحديد أو تعديل موقع استلام نشاطك. احفظ ملفك للاحتفاظ بالإحداثيات.",
  "The request could not be completed.": "تعذر إكمال الطلب.",
  "This order is already paid.": "هذا الطلب مدفوع بالفعل.",
  "This same-day delivery window has expired.": "انتهت فترة التوصيل لهذا اليوم.",
  "Transaction reference": "مرجع التحويل",
  "Type area, street or landmark": "اكتب المنطقة أو الشارع أو معلمًا بارزًا",
  "Unable to load API settings.": "تعذر تحميل إعدادات API.",
  "Unable to open WhatsApp": "تعذر فتح واتساب",
  "Unable to open email": "تعذر فتح البريد الإلكتروني",
  "Wallet activity": "نشاط المحفظة",
  "KWD": "د.ك",
  "deliveries": "توصيلات",
  "orders": "طلبات",
  "Charge:": "الرسوم:",
  "paid from available credit": "مدفوع من الرصيد المتاح",
  "Covered by available credit.": "مغطى بالرصيد المتاح.",
 "Transactions": "المعاملات",
 "Tap an entry for order and payment details. Green amounts are credits added to your wallet; the others are charges or payments you made.": "اضغط على أي سجل لعرض تفاصيل الطلب والدفع. المبالغ الموجبة أرصدة أُضيفت إلى محفظتك، والباقي رسوم أو مدفوعات قمت بها.",
 "Refund credits": "أرصدة الاسترداد",
 "Charges": "الرسوم",
 "No transactions for this filter yet.": "لا توجد معاملات لهذا التصنيف بعد.",
 "Verified": "تم التحقق",
 "Update requested": "مطلوب تحديث",
 "Contact unreachable": "تعذر الوصول إليك",
 "Verification in progress": "التحقق قيد التنفيذ",
 "RABTA has verified your WhatsApp and phone contact.": "تحققت ربط من واتساب ورقم هاتفك.",
 "RABTA needs you to update your business details. Open Account, correct them and save.": "تحتاج ربط إلى تحديث بيانات نشاطك. افتح الحساب وصحّحها ثم احفظ.",
 "RABTA could not reach you. Check your WhatsApp and phone number in Account.": "تعذر على ربط الوصول إليك. تحقق من رقم واتساب والهاتف في الحساب.",
 "RABTA is checking your WhatsApp and phone contact. You can create delivery requests meanwhile.": "تتحقق ربط من واتساب ورقم هاتفك. يمكنك إنشاء طلبات التوصيل في الأثناء.",
 "Update business profile": "تحديث ملف النشاط",
 "RABTA note:": "ملاحظة ربط:",
 "Awaiting RABTA confirmation of your transfer. The order is released to riders only after confirmation.": "بانتظار تأكيد ربط لتحويلك. يُتاح الطلب للسائقين بعد التأكيد فقط.",
 "Returned to you after a failed or refused delivery.": "أُعيد إليك بعد تعذر التوصيل أو رفضه.",
 "Any refund is credited to your wallet after review.": "يُضاف أي استرداد إلى محفظتك بعد المراجعة.",
 "Awaiting approval": "بانتظار الموافقة",
 "Suspended": "معلّق",
 "Revoked": "ملغى",
 "Not requested": "لم يُطلب",
 "Active (paused by platform)": "نشط (موقوف من المنصة)",
 "Your integration is approved. You can create API keys and save a webhook.": "تمت الموافقة على التكامل. يمكنك إنشاء مفاتيح API وحفظ ويب هوك.",
 "Your integration is approved, but the Platform Owner has disabled API credentials globally for now.": "تمت الموافقة على التكامل، لكن مالك المنصة عطّل بيانات اعتماد API مؤقتاً.",
 "RABTA is reviewing your API access request. You will be notified of the decision.": "تراجع ربط طلب وصولك إلى API. ستصلك إشعارات بالقرار.",
 "Your API access is suspended. Existing keys do not work until RABTA reactivates it. Contact RABTA support.": "تم تعليق وصولك إلى API. لن تعمل المفاتيح الحالية حتى تعيد ربط تفعيله. تواصل مع دعم ربط.",
 "Your API access was permanently revoked and cannot be restored. Contact RABTA support if you believe this is a mistake.": "تم إلغاء وصولك إلى API نهائياً ولا يمكن استعادته. تواصل مع دعم ربط إذا كنت ترى أن ذلك خطأ.",
 "Request API access to connect your online store. Order intake through the API is not yet activated.": "اطلب الوصول إلى API لربط متجرك الإلكتروني. استقبال الطلبات عبر API غير مفعّل بعد.",
 "Bulk": "جماعي",
 "In progress": "قيد التنفيذ",
 "Partially delivered": "مسلّم جزئياً",
 "Partially cancelled": "ملغى جزئياً",
 "This order cannot be paid right now.": "لا يمكن دفع هذا الطلب الآن.",
 "API integration": "تكامل API",
 "Back": "رجوع",
 "Create a delivery order": "إنشاء طلب توصيل",
 "Manage your business details, pickup map, API access and settings.": "أدر بيانات نشاطك وخريطة الاستلام والوصول إلى API والإعدادات.",
 "Next": "التالي",
 "Pay to send your request": "ادفع لإرسال طلبك",
 "READY TO SEND SOMETHING?": "جاهز لإرسال شيء؟",
 "Review your request": "راجع طلبك",
 "Send request": "إرسال الطلب",
  "Customer Google Maps link or address": "رابط خرائط Google للعميل أو عنوانه",
  "Choose the delivery location on the map or from the address suggestions so RABTA can price the route.": "اختر موقع التوصيل على الخريطة أو من اقتراحات العنوان حتى تتمكن RABTA من حساب تكلفة المسار.",
  "The request was sent but its confirmation was incomplete. Check Orders before retrying.": "تم إرسال الطلب، لكن لم يكتمل تأكيده. تحقق من صفحة الطلبات قبل إعادة المحاولة.",
  "Enter the transaction reference from your bank transfer.": "أدخل رقم مرجع التحويل من تطبيق البنك.",
  "Choose every delivery location on the map or from the address suggestions so RABTA can price the route.": "اختر موقع كل عملية توصيل على الخريطة أو من اقتراحات العنوان حتى تتمكن RABTA من حساب تكلفة المسار.",
  "Location permission is required to capture your business pickup point.": "يلزم السماح بالوصول إلى الموقع لتحديد نقطة استلام نشاطك التجاري.",
  "The GPS fix is outside Kuwait. Move to your business location and try again.": "موقع GPS المحدد خارج الكويت. انتقل إلى موقع نشاطك التجاري ثم حاول مرة أخرى.",
  "Enter the customer name, mobile and delivery area first.": "أدخل اسم العميل ورقم هاتفه ومنطقة التوصيل أولاً.",
  "Paste Google Maps link or type the address": "الصق رابط خرائط Google أو اكتب العنوان",
  "Find customer location": "تحديد موقع العميل",
  "Find this customer location": "تحديد موقع هذا العميل",
  "Finding location…": "جارٍ تحديد الموقع…",
  "Paste a Google Maps link or enter the customer address.": "الصق رابط خرائط Google أو أدخل عنوان العميل.",
  "Google Maps could not resolve this location.": "تعذر على خرائط Google تحديد هذا الموقع.",
  "Could not find this Google Maps location.": "تعذر العثور على هذا الموقع في خرائط Google.",
  "Customer location found. Check the pin and adjust it if needed.": "تم العثور على موقع العميل. تحقق من العلامة وعدّلها عند الحاجة.",
  "Customer location found. Check its pin and adjust it if needed.": "تم تحديد موقع العميل. تحقق من العلامة وعدّلها عند الحاجة.",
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

const LIGHT_C = { green: '#4656A8', bg: '#F6F7FB', ink: '#202824', muted: '#66716B', line: '#E1E7E1', white: '#FFFFFF', red: '#A83228' };
const DARK_C = { green: '#A5B4FC', bg: '#0D1712', ink: '#F1F5F2', muted: '#AAB9AF', line: '#34483D', white: '#1B2822', red: '#FF8A80' };
const WINDOWS = [{start:'08:00',end:'11:00',label:'8:00 AM – 11:00 AM'},{start:'11:00',end:'14:00',label:'11:00 AM – 2:00 PM'},{start:'14:00',end:'17:00',label:'2:00 PM – 5:00 PM'},{start:'17:00',end:'20:00',label:'5:00 PM – 8:00 PM'},{start:'21:00',end:'00:00',label:'9:00 PM – 12:00 AM'}];
const BUSINESS_CATEGORIES = ['Clothing/Fashion','Footwear','Beauty','Books','Food','Other'];
const money = (v: unknown) => v == null ? 'Awaiting confirmation' : Number(v).toFixed(3) + ' KWD';
const orderMatches = (filter: string, rawStatus: string) => {
  const status = normStatus(rawStatus);
  if (filter === 'waiting') return ['pending', 'confirmed'].includes(status);
  if (filter === 'onway') return ['assigned', 'picked_up', 'in_transit'].includes(status);
  if (filter === 'delivered') return status === 'delivered';
  if (filter === 'closed') return ['cancelled', 'returned'].includes(status);
  return true;
};
const err = (e: unknown) => e instanceof Error ? e.message : String(e ?? 'The request could not be completed.');
async function edgeFunctionError(error: unknown, data: any, fallback: string): Promise<string> {
  const direct = data?.error?.message ?? data?.message;
  if (direct) return String(direct);
  const context = (error as any)?.context;
  if (context && typeof context.clone === 'function') {
    try {
      const payload = await context.clone().json();
      const message = payload?.error?.message ?? payload?.message;
      if (message) return String(message);
    } catch {
      // Fall through to the SDK message when the response is not JSON.
    }
  }
  return error instanceof Error ? error.message : fallback;
}
const blankProfile = (): Profile => ({vendor_number:'',business_name:'',mobile_number:'',business_category:'',location_address:'',location_area:'',location_block:'',location_street:'',location_building:'',pickup_instructions:'',account_status:'pending',location_lat:null,location_lng:null});
const blankBulk = (): BulkRow => ({customer_name:'',customer_mobile:'',location_link:'',area:'',block:'',street:'',building:'',instructions:'',delivery_lat:null,delivery_lng:null});
const kuwaitDate = (days = 0) => {
  const parts = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kuwait',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const y=Number(parts.find(p=>p.type==='year')?.value),m=Number(parts.find(p=>p.type==='month')?.value),d=Number(parts.find(p=>p.type==='day')?.value);
  return new Date(Date.UTC(y,m-1,d+days)).toISOString().slice(0,10);
};
const Field = ({label,value,onChange,placeholder,keyboardType,multiline=false}: {label:string;value:string;onChange:(v:string)=>void;placeholder?:string;keyboardType?:'default'|'phone-pad'|'numeric'|'email-address';multiline?:boolean}) => {
  const { isRTL, isDark } = useRabtaPreferences();
  const s = createVendorStyles(isDark, isRTL);
  return <View style={s.field}><Text style={[s.fieldLabel,isRTL&&{textAlign:'right'}]}>{label}</Text><TextInput value={value} onChangeText={onChange} placeholder={placeholder ?? label} keyboardType={keyboardType ?? 'default'} multiline={multiline} style={[s.input,multiline&&s.multiline,isRTL?{writingDirection:'rtl',textAlign:'right'}:{writingDirection:'ltr',textAlign:'left'}]} placeholderTextColor="#89938C"/></View>;
};
function Action({label,onPress,secondary=false,danger=false,disabled=false}: {label:string;onPress:()=>void;secondary?:boolean;danger?:boolean;disabled?:boolean}) {
  const { isDark, isRTL } = useRabtaPreferences();
  const s = createVendorStyles(isDark, isRTL);
  return <Pressable disabled={disabled} onPress={onPress} style={[s.action,secondary&&s.secondary,danger&&s.danger,disabled&&s.disabled]}><Text style={[s.actionText,secondary&&s.secondaryText]}>{label}</Text></Pressable>;
}
function Tabs({value,onPick}:{value:Section;onPick:(v:Section)=>void}) {
  const { isDark, isRTL } = useRabtaPreferences();
  const s = createVendorStyles(isDark, isRTL);
  const tabs: [Section,string,string][]=[['overview','Home','⌂'],['create','New order','＋'],['orders','Orders','▤'],['finance','Wallet','▣'],['profile','Account','♙']];
  return <View style={s.tabs}>{tabs.map(([id,label,glyph])=>{const key=id;const selected=value===key||(key==='profile'&&(value==='api'||value==='alerts'));return <Pressable key={key} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{selected}} onPress={()=>onPick(key)} style={s.tab}><Text accessible={false} style={[s.tabIcon,selected&&s.tabTextActive]}>{glyph}</Text><Text numberOfLines={1} style={[s.tabText,selected&&s.tabTextActive]}>{label}</Text>{selected?<View style={s.tabIndicator}/>:null}</Pressable>;})}</View>;
}

export default function VendorDashboard({onSignOut}:{onSignOut:()=>void}) {
  const { isRTL, isDark } = useRabtaPreferences();
  const C = isDark ? DARK_C : LIGHT_C;
  const s = createVendorStyles(isDark, isRTL);
  const [section,setSection]=useState<Section>('overview');
  const [categoryOpen,setCategoryOpen]=useState(false);
  const [profile,setProfile]=useState<Profile>(blankProfile());
  const [orders,setOrders]=useState<Order[]>([]);
  const [alerts,setAlerts]=useState<Notice[]>([]);
  const [payments,setPayments]=useState<Row[]>([]);
  const [expandedHistory,setExpandedHistory]=useState<string|null>(null);
  const [apiData,setApiData]=useState<any>(null);
  const [apiSecret,setApiSecret]=useState('');
  const [apiLabel,setApiLabel]=useState('My online store');
  const [apiEndpoint,setApiEndpoint]=useState('');
  const [apiBusy,setApiBusy]=useState(false);
  const [walletHistory,setWalletHistory]=useState<Row[]>([]);
  const [charges,setCharges]=useState<Row[]>([]);
  const [account,setAccount]=useState<Row|null>(null);
  const [supportSettings,setSupportSettings]=useState<Record<string,string>>({});
  const [walletBalance,setWalletBalance]=useState(0);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [locationBusy,setLocationBusy]=useState(false);
  const [resolvingDeliveryLocation,setResolvingDeliveryLocation]=useState(false);
  const [locationPermissionGranted,setLocationPermissionGranted]=useState(false);
  const [locationAccuracy,setLocationAccuracy]=useState<number|null>(null);
  const [refreshing,setRefreshing]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [mode,setMode]=useState<'single'|'bulk'>('single');
  const [customer,setCustomer]=useState({name:'',mobile:'',location_link:'',area:'',block:'',street:'',building:'',instructions:'',delivery_lat:null as number|null,delivery_lng:null as number|null});
  const [bulk,setBulk]=useState<BulkRow[]>([blankBulk(),blankBulk()]);
  const [schedule,setSchedule]=useState<'instant'|'same_day'|'scheduled'>('instant');
  const [date,setDate]=useState(kuwaitDate(1));
  const [windowKey,setWindowKey]=useState('08:00|11:00');
  const [paymentAmount,setPaymentAmount]=useState('');
  const [paymentReference,setPaymentReference]=useState('');
  const [payTarget,setPayTarget]=useState<{ids:string[];amount:number}|null>(null);
  const [pending,setPending]=useState<{orders:unknown[];legs:unknown[];singles:unknown[]|null;due:number;count:number;key:string}|null>(null);
  const [busyOrderIds,setBusyOrderIds]=useState<string[]>([]);
  const [cancelTarget,setCancelTarget]=useState<Order|null>(null);
  const [cancelReason,setCancelReason]=useState('');
  const [filter,setFilter]=useState('all');
  const [ledgerFilter,setLedgerFilter]=useState<LedgerFilter>('all');

  useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(''),5000);return()=>clearTimeout(timer);},[notice]);
  useEffect(()=>{if(!error)return;const timer=setTimeout(()=>setError(''),7000);return()=>clearTimeout(timer);},[error]);

  const loadProfile = useCallback(async () => {
    const {data:{user},error:userError}=await supabase.auth.getUser();
    if(userError||!user) throw userError??new Error('Please sign in again.');
    const [profileResult,supportResult]=await Promise.all([
      supabase.from('vendor_profiles').select('*').eq('user_id',user.id).maybeSingle(),
      supabase.from('platform_settings').select('setting_key,setting_value').in('setting_key',['support_whatsapp','support_email','support_message_en','support_message_ar','support_hours_en','support_hours_ar']),
    ]);
    if(profileResult.error) throw profileResult.error;
    if(supportResult.error) throw supportResult.error;
    const data=profileResult.data;
    setSupportSettings(Object.fromEntries((supportResult.data??[]).map((item:any)=>[item.setting_key,String(item.setting_value??'')])));
    if(data) {
      const savedLat=Number(data.location_lat),savedLng=Number(data.location_lng);
      const savedPinIsInKuwait=Number.isFinite(savedLat)&&Number.isFinite(savedLng)&&savedLat>=28.4&&savedLat<=30.2&&savedLng>=46.5&&savedLng<=48.7;
      setProfile({
        ...blankProfile(),...data,        vendor_number:data.vendor_number??'',business_name:data.business_name??'',mobile_number:data.mobile_number??'',
        business_category:data.business_category??'',location_address:data.location_address??'',location_area:data.location_area??'',        location_block:data.location_block??'',location_street:data.location_street??'',location_building:data.location_building??'',
        pickup_instructions:data.pickup_instructions??'',account_status:data.account_status??'pending',
        location_lat:savedPinIsInKuwait?savedLat:null,location_lng:savedPinIsInKuwait?savedLng:null,
      } as Profile);
    }
    else setProfile(blankProfile());
  },[]);
  const loadOrders = useCallback(async () => {
    const {data,error:e}=await supabase.from('delivery_orders')
      .select('id,order_number,vendor_order_number,vendor_serial,status,customer_name,customer_mobile,delivery_address,created_at,rabta_service_fee,payment_status,source_channel,api_integration_vendor_user_id,external_order_reference,credit_applied,paid_at,schedule_type,scheduled_date,delivery_window_start,delivery_window_end,batch_id,batch:delivery_batches(batch_number)')
      .order('created_at',{ascending:false}).limit(150);
    if(e) throw e;
    setOrders((data??[]) as Order[]);
  },[]);
  const loadFinance = useCallback(async () => {
    const [summary,history,activeAccount,outstanding,myPayments]=await Promise.all([
      supabase.rpc('vendor_wallet_summary'),
      supabase.rpc('vendor_wallet_history',{p_limit:50}),
      supabase.rpc('vendor_active_payment_account'),
      supabase.rpc('vendor_outstanding_cancellation_charges'),
      supabase.rpc('vendor_my_payments',{p_limit:30}),
    ]);
    const first=(v:any)=>Array.isArray(v)?v[0]:v;
    if(summary.error) throw summary.error;
    if(history.error) throw history.error;
    if(activeAccount.error) throw activeAccount.error;
    if(outstanding.error) throw outstanding.error;
    if(myPayments.error) setPayments([]); else setPayments((myPayments.data??[]) as Row[]);
    setWalletBalance(Number(first(summary.data)?.available_balance??0));
    setWalletHistory((history.data??[]) as Row[]);
    setAccount((first(activeAccount.data)??null) as Row|null);
    setCharges((outstanding.data??[]) as Row[]);
  },[]);
  const loadAlerts = useCallback(async () => {
    const {data,error:e}=await supabase.rpc('my_notifications',{p_limit:50});
    if(e) throw e;
    setAlerts((data??[]) as Notice[]);
  },[]);
  const load = useCallback(async () => {
    setError('');setNotice('');
    try { await Promise.all([loadProfile(),loadOrders(),loadFinance(),loadAlerts()]); }
    catch(e){setError(err(e));}
    finally {setLoading(false);setRefreshing(false);}
  },[loadProfile,loadOrders,loadFinance,loadAlerts]);
  useEffect(()=>{void load();},[load]);
  // Keep notifications, approval status and orders current: on app resume and every 45 s while open.
  const sectionRef=useRef<Section>('overview');
  useEffect(()=>{sectionRef.current=section;},[section]);
  const lastSyncRef=useRef(0);
  useEffect(()=>{
    const sync=()=>{
      const now=Date.now(); if(now-lastSyncRef.current<5000) return; lastSyncRef.current=now;
      void loadAlerts().catch(()=>undefined);
      void loadOrders().catch(()=>undefined);
      void loadFinance().catch(()=>undefined);
      // Do not overwrite profile edits in progress.
      if(sectionRef.current!=='profile') void loadProfile().catch(()=>undefined);
    };
    const sub=AppState.addEventListener('change',st=>{if(st==='active')sync();});
    const timer=setInterval(()=>{if(AppState.currentState==='active')sync();},45000);
    return()=>{sub.remove();clearInterval(timer);};
  },[loadAlerts,loadOrders,loadFinance,loadProfile]);
  async function refreshApi(){setApiBusy(true);try{const {data,error:e}=await supabase.functions.invoke('vendor-api',{body:{action:'vendor_summary'}});if(e||data?.error)throw new Error(await edgeFunctionError(e,data,'Unable to load API settings.'));setApiData(data);}catch(e){setError(err(e));}finally{setApiBusy(false);}}
  async function runApi(body:Record<string,unknown>,success:string){setApiBusy(true);setError('');setNotice('');try{const {data,error:e}=await supabase.functions.invoke('vendor-api',{body});if(e||data?.error)throw new Error(await edgeFunctionError(e,data,'API action failed.'));if(data?.secret)setApiSecret(data.secret);setNotice(data?.message??success);await refreshApi();}catch(e){setError(err(e));}finally{setApiBusy(false);}}
  useEffect(()=>{if(section==='api')void refreshApi();},[section]);
  const count=(statuses:string[])=>orders.filter(o=>statuses.includes(o.status)).length;
  const [orderSearch,setOrderSearch]=useState('');
  const [createStep,setCreateStep]=useState(0);
  const visibleOrders=orders.filter(o=>orderMatches(filter,o.status)).filter(o=>{const q=orderSearch.trim().toLowerCase();return !q||[o.order_number,o.vendor_order_number,batchNumber(o),o.customer_name,o.customer_mobile].some(v=>String(v??'').toLowerCase().includes(q));});
  // Bulk orders stay together; the batch status is aggregated from ALL children, not just the filtered ones.
  const groupedOrders=visibleOrders.reduce<Order[]>((acc,o)=>{if(o.batch_id){const at=acc.findIndex(x=>x.batch_id===o.batch_id);if(at>=0){let end=at;while(end+1<acc.length&&acc[end+1].batch_id===o.batch_id)end++;acc.splice(end+1,0,o);return acc;}}acc.push(o);return acc;},[]);
  const batchHeaderFor=new Map<string,{number:string;count:number;status:ReturnType<typeof bulkAggregate>}>();
  {const seen=new Set<string>();for(const o of groupedOrders){if(o.batch_id&&!seen.has(o.batch_id)){seen.add(o.batch_id);const kids=orders.filter(x=>x.batch_id===o.batch_id);batchHeaderFor.set(o.id,{number:batchNumber(o),count:kids.length,status:bulkAggregate(kids)});}}}
  const scheduleValues=()=>{
    if(schedule==='instant') return {schedule_type:'instant',scheduled_date:null,delivery_window_start:null,delivery_window_end:null};
    const win=WINDOWS.find(w=>w.start+'|'+w.end===windowKey);
    if(!win) throw new Error('Select a valid delivery window.');
    const chosen=schedule==='same_day'?kuwaitDate():date;
    if(!chosen) throw new Error('Select a delivery date.');
    if(schedule==='scheduled'&&chosen<=kuwaitDate()) throw new Error('Scheduled delivery must use a future Kuwait date.');
    if(schedule==='same_day'){
      const now=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kuwait',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
      const minutes=Number(now.find(p=>p.type==='hour')?.value)*60+Number(now.find(p=>p.type==='minute')?.value);
      const end=win.end==='00:00'?1440:Number(win.end.slice(0,2))*60+Number(win.end.slice(3));
      if(minutes>=end) throw new Error('This same-day delivery window has expired.');
    }
    return {schedule_type:schedule,scheduled_date:chosen,delivery_window_start:win.start,delivery_window_end:win.end};
  };
  async function resolveGoogleMapsLocation(input:string) {
    const value=input.trim();
    if(!value) throw new Error('Paste a Google Maps link or enter the customer address.');
    const {data,error:invokeError}=await supabase.functions.invoke('resolve-google-maps-location',{body:{input:value}});
    if(invokeError||data?.error) throw new Error(await edgeFunctionError(invokeError,data,'Could not find this Google Maps location.'));
    if(!data?.success||!Number.isFinite(Number(data.lat))||!Number.isFinite(Number(data.lng))) {
      throw new Error(String(data?.error||'Google Maps could not resolve this location.'));
    }
    return {lat:Number(data.lat),lng:Number(data.lng),address:String(data.formattedAddress||value)};
  }
  async function resolveSingleCustomerLocation() {
    setResolvingDeliveryLocation(true);setError('');setNotice('');
    try {
      const resolved=await resolveGoogleMapsLocation(customer.location_link);
      setCustomer(p=>({...p,area:resolved.address,delivery_lat:resolved.lat,delivery_lng:resolved.lng}));
      setNotice('Customer location found. Check the pin and adjust it if needed.');
    } catch(e) { setError(err(e)); }
    finally { setResolvingDeliveryLocation(false); }
  }
  async function resolveBulkCustomerLocation(index:number) {
    const item=bulk[index];
    if(!item) return;
    setResolvingDeliveryLocation(true);setError('');setNotice('');
    try {
      const resolved=await resolveGoogleMapsLocation(item.location_link);
      setBulk(current=>current.map((row,i)=>i===index?{...row,area:resolved.address,delivery_lat:resolved.lat,delivery_lng:resolved.lng}:row));
      setNotice('Customer location found. Check its pin and adjust it if needed.');
    } catch(e) { setError(err(e)); }
    finally { setResolvingDeliveryLocation(false); }
  }
  async function createSingle() {
    if(!profile.location_address?.trim()) throw new Error('Save your business pickup address in Profile first.');
    if(!customer.name.trim()||!customer.mobile.trim()||!customer.area.trim()||!customer.block.trim()||!customer.street.trim()||!customer.building.trim()) throw new Error('Complete all required customer and delivery address fields.');
    const {data:userData,error:userError}=await supabase.auth.getUser();
    if(userError||!userData.user) throw userError??new Error('Please sign in again.');
    const address=[customer.area.trim(),'Block '+customer.block.trim(),'Street '+customer.street.trim(),'Building '+customer.building.trim()].join(', ');
    if(customer.delivery_lat==null||customer.delivery_lng==null||profile.location_lat==null||profile.location_lng==null) throw new Error('Choose the delivery location on the map or from the address suggestions so RABTA can price the route.');
    const sv=scheduleValues();
    const order={
      customer_name:customer.name.trim(),customer_mobile:customer.mobile.trim(),delivery_address:address,
      delivery_area:customer.area.trim(),delivery_block:customer.block.trim(),delivery_street:customer.street.trim(),
      delivery_building:customer.building.trim(),delivery_instructions:customer.instructions.trim(),
      delivery_lat:customer.delivery_lat,delivery_lng:customer.delivery_lng,pickup_lat:profile.location_lat,pickup_lng:profile.location_lng,pickup_instructions:profile.pickup_instructions||'',...sv,
    };
    const quote=await quoteDeliveries({lat:Number(profile.location_lat),lng:Number(profile.location_lng)},[{lat:customer.delivery_lat,lng:customer.delivery_lng}],sv.schedule_type,sv.delivery_window_start);
    await beginPayment({orders:[order],legs:quote.legs,singles:null,due:amountDue(quote.total,walletBalance),count:1,key:newIdempotencyKey()});
  }
  /** Payment-first: nothing is created until the transaction reference is submitted (or credit covers the full price). */
  async function beginPayment(p:{orders:unknown[];legs:unknown[];singles:unknown[]|null;due:number;count:number;key:string}) {
    if(p.due<=0.0004){await submitPayment(p,'');return;}
    setPending(p);
  }
  async function submitPayment(p:{orders:unknown[];legs:unknown[];singles:unknown[]|null;due:number;count:number;key:string},reference:string) {
    const {data,error:e}=await supabase.rpc('vendor_submit_order_with_payment',{p_orders:p.orders,p_legs:p.legs,p_singles:p.singles,p_live_factor:1,p_payment_reference:reference||null,p_idempotency_key:p.key});
    if(e) throw e; // the pending submission and its key are kept, so a retry cannot create a duplicate
    const res=data as {paid?:boolean;batch_number?:string;orders?:{order_number:string;vendor_order_number?:string|null}[]}|null;
    if(!res?.orders?.length) throw new Error('The request was sent but its confirmation was incomplete. Check Orders before retrying.');
    const refs=res.orders.map(o=>(o.vendor_order_number?o.vendor_order_number+' · ':'')+o.order_number).join(', ');
    const label=res.batch_number?'Bulk request · '+res.batch_number+' · '+res.orders.length+' deliveries ('+refs+')':refs;
    setPending(null);setPaymentReference('');
    setCustomer({name:'',mobile:'',location_link:'',area:'',block:'',street:'',building:'',instructions:'',delivery_lat:null,delivery_lng:null});
    setBulk([blankBulk(),blankBulk()]);
    await loadOrders();await loadFinance();
    setNotice(res.paid?'Paid from your credit · '+label:'Payment details sent · '+label+' · riders see it after RABTA confirms your transfer.');
    setCreateStep(0);setSection('orders');
  }
  async function sendPendingPayment() {
    if(!pending) return;
    if(paymentReference.trim().length<3){setError('Enter the transaction reference from your bank transfer.');return;}
    setBusy(true);setError('');
    try{await submitPayment(pending,paymentReference.trim());}
    catch(e){setError(err(e));}
    finally{setBusy(false);}
  }
  async function createBulk() {
    if(!profile.location_address?.trim()) throw new Error('Save your business pickup address in Profile first.');
    if(bulk.length<2||bulk.length>7) throw new Error('A bulk batch must contain between 2 and 7 deliveries.');
    const prepared=bulk.map((b,i)=>{
      if(!b.customer_name.trim()||!b.customer_mobile.trim()||!b.area.trim()||!b.block.trim()||!b.street.trim()||!b.building.trim()) throw new Error('Complete all required details for delivery '+(i+1)+'.');
      return {customer_name:b.customer_name.trim(),customer_mobile:b.customer_mobile.trim(),delivery_address:[b.area.trim(),'Block '+b.block.trim(),'Street '+b.street.trim(),'Building '+b.building.trim()].join(', '),delivery_area:b.area.trim(),delivery_block:b.block.trim(),delivery_street:b.street.trim(),delivery_building:b.building.trim(),delivery_instructions:b.instructions.trim(),delivery_lat:b.delivery_lat,delivery_lng:b.delivery_lng,pickup_lat:profile.location_lat,pickup_lng:profile.location_lng,...scheduleValues()};
    });
    if(bulk.some(b=>b.delivery_lat==null||b.delivery_lng==null)||profile.location_lat==null||profile.location_lng==null) throw new Error('Choose every delivery location on the map or from the address suggestions so RABTA can price the route.');
    const sv=scheduleValues();
    const quote=await quoteDeliveries({lat:Number(profile.location_lat),lng:Number(profile.location_lng)},bulk.map(b=>({lat:b.delivery_lat as number,lng:b.delivery_lng as number})),sv.schedule_type,sv.delivery_window_start);
    await beginPayment({orders:prepared,legs:quote.legs,singles:quote.singles,due:amountDue(quote.total,walletBalance),count:prepared.length,key:newIdempotencyKey()});
  }  async function submitOrder() {
    setBusy(true);setError('');setNotice('');
    try {if(mode==='single') await createSingle(); else await createBulk();}
    catch(e){setError(err(e));}
    finally {setBusy(false);}
  }
  async function saveProfile() {
    setBusy(true);setError('');setNotice('');
    try {
      const {data,error:e}=await supabase.auth.getUser();
      if(e||!data.user) throw e??new Error('Please sign in again.');
      const businessName=String(profile.business_name??'').trim();
      const mobileNumber=String(profile.mobile_number??'').trim();
      const area=String(profile.location_area??'').trim();
      const block=String(profile.location_block??'').trim();
      const street=String(profile.location_street??'').trim();
      const building=String(profile.location_building??'').trim();
      const instructions=String(profile.pickup_instructions??'').trim();
      const address=[area,block?'Block '+block:'',street?'Street '+street:'',building?'Building '+building:''].filter(Boolean).join(', ');
      if(!businessName||!mobileNumber||!area||!block||!street||!building) throw new Error('Complete your business name, mobile number and pickup address.');
      if(!BUSINESS_CATEGORIES.includes(String(profile.business_category??''))) throw new Error('Select a valid business category.');
      const values={user_id:data.user.id,business_name:businessName,mobile_number:mobileNumber,business_category:String(profile.business_category??''),location_address:address,location_area:area,location_block:block,location_street:street,location_building:building,pickup_instructions:instructions,location_lat:profile.location_lat,location_lng:profile.location_lng};
      const result=profile.vendor_number
        ? await supabase.from('vendor_profiles').update(values).eq('user_id',data.user.id)
        : await supabase.from('vendor_profiles').insert(values);
      if(result.error) throw result.error;
      await loadProfile();setNotice('Business profile saved. Verification status: '+(profile.account_status||'pending')+'.');
    } catch(e){setError(err(e));}
    finally {setBusy(false);}
  }
  async function useCurrentGpsLocation() {
    setLocationBusy(true);setError('');setNotice('');
    try {
      let permission=await Location.getForegroundPermissionsAsync();
      if(!permission.granted) permission=await Location.requestForegroundPermissionsAsync();
      if(!permission.granted) throw new Error('Location permission is required to capture your business pickup point.');
      setLocationPermissionGranted(true);
      const fix=await Location.getCurrentPositionAsync({
        accuracy:Location.Accuracy.High,
        mayShowUserSettingsDialog:true,
      });
      const {latitude,longitude,accuracy}=fix.coords;
      if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude<28.4||latitude>30.2||longitude<46.5||longitude>48.7) {
        throw new Error('The GPS fix is outside Kuwait. Move to your business location and try again.');
      }
      setProfile(p=>({...p,location_lat:latitude,location_lng:longitude}));
      setLocationAccuracy(typeof accuracy==='number'?accuracy:null);
      setNotice(typeof accuracy==='number'
        ? 'GPS pin captured. Estimated accuracy: '+Math.round(accuracy)+' m. Save your business profile to keep it.'
        : 'GPS pin captured. Save your business profile to keep it.');
    } catch(e) { setError(err(e)); }
    finally { setLocationBusy(false); }
  }
  async function cancelOrder(order:Order) {
    const reason=cancelReason.trim();
    if(reason.length<5){setError('Enter a cancellation reason of at least 5 characters.');return;}
    setBusy(true);setError('');
    try {
      const {data,error:e}=await supabase.rpc('rabta_vendor_cancel_order',{p_order_id:order.id,p_reason:reason});
      if(e) throw e;
      const info=(data??{}) as {charge_amount?:number;refunded_amount?:number};
      setNotice('Order cancelled. Refund: '+Number(info.refunded_amount??0).toFixed(3)+' KWD · Charge: '+Number(info.charge_amount??0).toFixed(3)+' KWD.');
      setCancelTarget(null);setCancelReason('');await loadOrders();await loadFinance();
    } catch(e){setError(err(e));}
    finally {setBusy(false);}
  }
  async function startPayment(ids:string[]) {
    setBusy(true);setError('');setBusyOrderIds(c=>[...c,...ids]);
    try {
      const {data,error:e}=await supabase.rpc('vendor_pay_orders_with_credit',{p_order_ids:ids});
      if(e) throw e;
      const amount=Number((data as any)?.amount_to_pay??0);
      await loadOrders();await loadFinance();
      if(amount>0.0004) setPayTarget({ids,amount});
      else setNotice('Order payment covered by available credit.');
    } catch(e){setError(err(e));}
    finally {setBusy(false);setBusyOrderIds(c=>c.filter(id=>!ids.includes(id)));}
  }
  async function sendPayment() {
    if(!payTarget||Number(paymentAmount||payTarget.amount)<=0||paymentReference.trim().length<3){setError('Enter the payment amount and transaction reference.');return;}
    setBusy(true);setError('');
    try {
      const {error:e}=await supabase.rpc('vendor_submit_payment_for_orders',{p_order_ids:payTarget.ids,p_amount:Number(paymentAmount||payTarget.amount),p_payment_reference:paymentReference.trim()});
      if(e) throw e;
      setPayTarget(null);setPaymentAmount('');setPaymentReference('');
      setNotice('Payment details submitted. RABTA must verify the transfer before it is confirmed.');
      await loadOrders();await loadFinance();
    } catch(e){setError(err(e));}
    finally {setBusy(false);}
  }
  async function markRead(ids:string[]|null) {
    setBusy(true);
    try {const {error:e}=await supabase.rpc('mark_notifications_read',{p_ids:ids});if(e)throw e;await loadAlerts();}
    catch(e){setError(err(e));}
    finally {setBusy(false);}
  }
  async function payFromOrder(order:Order) {
    if(!canPayOrder(order)){setNotice('This order cannot be paid right now.');return;}
    await startPayment([order.id]);
  }
  const updateProfile=(key:keyof Profile,value:string)=>setProfile(p=>({...p,[key]:value}));
  const unreadAlerts=alerts.filter(a=>!a.read_at).length;
  const header=<View style={s.header}><View><Text style={s.brand}>RABTA</Text><Text style={s.subtitle}>BUSINESS APP</Text></View><HeaderControls unread={unreadAlerts} onBell={()=>setSection('alerts')}/></View>;
  if(loading) return <View style={s.root}>{header}</View>;
  return <View style={s.root}>{header}
    {!!error&&<Text style={s.error}>{error}</Text>}{!!notice&&<Text style={s.notice}>{notice}</Text>}
    <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={()=>{setRefreshing(true);void load();}}/>}>
      {section==='overview'&&<><Text style={s.eyebrow}>YOUR BUSINESS</Text><Text style={s.title}>Business overview</Text><Text style={s.copy}>Your delivery requests, account status and finance at a glance.</Text>
        <View style={s.hero}><Text style={s.heroKicker}>READY TO SEND SOMETHING?</Text><Text style={s.heroTitle}>Create a delivery order</Text><Pressable accessibilityRole="button" onPress={()=>{setCreateStep(0);setSection('create');}} style={s.heroButton}><Text style={s.heroButtonText}>New order</Text></Pressable></View>
        <View style={s.stats}>
          {([
            ['all', 'All orders', orders.length],
            ['waiting', 'Waiting', count(['pending','confirmed'])],
            ['onway', 'On the way', count(['assigned','picked_up','in_transit'])],
            ['delivered', 'Delivered', count(['delivered'])],
          ] as const).map(([target,label,total]) => (
            <Pressable key={target} accessibilityRole="button" accessibilityLabel={label + ': ' + total + ' orders'} onPress={() => { setFilter(target); setSection('orders'); }} style={s.stat}>
              <Text style={s.number}>{total}</Text><Text style={s.statLabel}>{label}</Text>
              <Text style={s.statHint}>View orders →</Text>
            </Pressable>
          ))}
        </View>
        {(()=>{const v=verificationInfo(profile);return <View style={s.card}><Text style={s.cardTitle}>Business verification</Text><Text style={s.status}>{v.label}</Text><Text style={s.copy}>{v.message}</Text>{!!v.note&&v.needsAction&&<Text style={s.copy}>RABTA note: {v.note}</Text>}<Action label={v.needsAction?'Update business profile':'Manage business profile'} onPress={()=>setSection('profile')} secondary={!v.needsAction}/></View>;})()}
        <View style={s.card}><Text style={s.cardTitle}>Available business credit</Text><Text style={s.balance}>{walletBalance.toFixed(3)} KWD</Text><Action label="Open wallet and payments" onPress={()=>setSection('finance')}/></View>
      </>}
      {section==='create'&&<><Text style={s.title}>Create delivery request</Text><Text style={s.copy}>Pickup is taken from your saved business address.</Text>
        <View style={s.stepper}>{['Customer','Schedule','Review'].map((label,i)=><View key={label} style={[s.stepPill,createStep===i&&s.stepPillOn,createStep>i&&s.stepPillDone]}><Text style={[s.stepText,createStep===i&&s.stepTextOn]}>{i+1} · {label}</Text></View>)}</View>
        {createStep===0&&<View style={s.row}><Action label="Single delivery" secondary={mode!=='single'} onPress={()=>setMode('single')}/><Action label="Bulk delivery (2–7)" secondary={mode!=='bulk'} onPress={()=>setMode('bulk')}/></View>}
        {createStep===0&&(mode==='single'?<View style={s.card}><Field label="Customer name" value={customer.name} onChange={v=>setCustomer(p=>({...p,name:v}))}/><Field label="Customer mobile" value={customer.mobile} onChange={v=>setCustomer(p=>({...p,mobile:v}))} keyboardType="phone-pad"/><Field label="Customer Google Maps link or address" value={customer.location_link} onChange={v=>setCustomer(p=>({...p,location_link:v,delivery_lat:null,delivery_lng:null}))} placeholder="Paste Google Maps link or type the address"/><Action label={resolvingDeliveryLocation?'Finding location…':'Find customer location'} secondary disabled={resolvingDeliveryLocation||!customer.location_link.trim()} onPress={()=>void resolveSingleCustomerLocation()}/><AddressAutocomplete label="Search customer address in Kuwait" value={[customer.area,customer.street,customer.building].filter(Boolean).join(', ')} placeholder="Type area, street or landmark" onChange={v=>setCustomer(p=>({...p,area:v}))} onSelect={(result:KuwaitAddressResult)=>setCustomer(p=>({...p,area:result.area||p.area,street:result.street||p.street,building:result.building||p.building,delivery_lat:result.lat,delivery_lng:result.lng}))}/><Field label="Delivery area" value={customer.area} onChange={v=>setCustomer(p=>({...p,area:v}))}/><Field label="Block" value={customer.block} onChange={v=>setCustomer(p=>({...p,block:v}))}/><Field label="Street" value={customer.street} onChange={v=>setCustomer(p=>({...p,street:v}))}/><Field label="Building" value={customer.building} onChange={v=>setCustomer(p=>({...p,building:v}))}/><Text style={s.fieldLabel}>CUSTOMER DELIVERY PIN</Text><RabtaMap selectable height={210} points={customer.delivery_lat!=null&&customer.delivery_lng!=null?[{lat:customer.delivery_lat,lng:customer.delivery_lng,label:'Customer delivery'}]:[]} onSelect={(lat,lng)=>setCustomer(p=>({...p,delivery_lat:lat,delivery_lng:lng}))}/><Text style={s.meta}>{customer.delivery_lat!=null&&customer.delivery_lng!=null?'Pinned: '+customer.delivery_lat.toFixed(6)+', '+customer.delivery_lng.toFixed(6):'Optional: tap the map to pin the customer location'}</Text><Field label="Delivery instructions (optional)" value={customer.instructions} onChange={v=>setCustomer(p=>({...p,instructions:v}))} multiline/></View>
          :<View>{bulk.map((b,i)=><View key={i} style={s.card}><View style={s.row}><Text style={s.cardTitle}>Delivery {i+1}</Text>{bulk.length>2&&<Action label="Remove" danger onPress={()=>setBulk(v=>v.filter((_,n)=>n!==i))}/>}</View><Field label="Customer name" value={b.customer_name} onChange={v=>setBulk(a=>a.map((x,n)=>n===i?{...x,customer_name:v}:x))}/><Field label="Customer mobile" value={b.customer_mobile} onChange={v=>setBulk(a=>a.map((x,n)=>n===i?{...x,customer_mobile:v}:x))} keyboardType="phone-pad"/><Field label="Customer Google Maps link or address" value={b.location_link} onChange={v=>setBulk(a=>a.map((x,n)=>n===i?{...x,location_link:v,delivery_lat:null,delivery_lng:null}:x))} placeholder="Paste Google Maps link or type the address"/><Action label={resolvingDeliveryLocation?'Finding location…':'Find this customer location'} secondary disabled={resolvingDeliveryLocation||!b.location_link.trim()} onPress={()=>void resolveBulkCustomerLocation(i)}/><AddressAutocomplete label="Search delivery address in Kuwait" value={[b.area,b.street,b.building].filter(Boolean).join(', ')} placeholder="Type area, street or landmark" onChange={v=>setBulk(a=>a.map((x,n)=>n===i?{...x,area:v}:x))} onSelect={(result:KuwaitAddressResult)=>setBulk(a=>a.map((x,n)=>n===i?{...x,area:result.area||x.area,street:result.street||x.street,building:result.building||x.building,delivery_lat:result.lat,delivery_lng:result.lng}:x))}/><Field label="Area" value={b.area} onChange={v=>setBulk(a=>a.map((x,n)=>n===i?{...x,area:v}:x))}/><Field label="Block" value={b.block} onChange={v=>setBulk(a=>a.map((x,n)=>n===i?{...x,block:v}:x))}/><Field label="Street" value={b.street} onChange={v=>setBulk(a=>a.map((x,n)=>n===i?{...x,street:v}:x))}/><Field label="Building" value={b.building} onChange={v=>setBulk(a=>a.map((x,n)=>n===i?{...x,building:v}:x))}/><Text style={s.fieldLabel}>DELIVERY {i+1} MAP PIN</Text><RabtaMap selectable height={190} points={b.delivery_lat!=null&&b.delivery_lng!=null?[{lat:b.delivery_lat,lng:b.delivery_lng,label:'Delivery '+(i+1)}]:[]} onSelect={(lat,lng)=>setBulk(a=>a.map((x,n)=>n===i?{...x,delivery_lat:lat,delivery_lng:lng}:x))}/><Text style={s.meta}>{b.delivery_lat!=null&&b.delivery_lng!=null?'Pinned: '+b.delivery_lat.toFixed(5)+', '+b.delivery_lng.toFixed(5):'Optional: tap to pin this delivery'}</Text><Field label="Instructions (optional)" value={b.instructions} onChange={v=>setBulk(a=>a.map((x,n)=>n===i?{...x,instructions:v}:x))}/></View>)}{bulk.length<7&&<Action label="Add another delivery" secondary onPress={()=>setBulk(v=>[...v,blankBulk()])}/>}</View>)}
        {createStep===1&&<View style={s.card}><Text style={s.cardTitle}>Delivery schedule</Text><View style={s.row}>{(['instant','same_day','scheduled'] as const).map(v=><Action key={v} label={v==='same_day'?'Same day':v==='instant'?'Instant':'Scheduled'} secondary={schedule!==v} onPress={()=>setSchedule(v)}/>)}</View>
          {schedule!=='instant'&&<><Field label="Delivery date (YYYY-MM-DD)" value={schedule==='same_day'?kuwaitDate():date} onChange={setDate}/><Text style={s.fieldLabel}>Delivery window</Text>{WINDOWS.map(w=><Pressable key={w.start} onPress={()=>setWindowKey(w.start+'|'+w.end)} style={[s.choice,windowKey===w.start+'|'+w.end&&s.choiceSelected]}><Text style={s.choiceText}>{w.label}</Text></Pressable>)}</>}
        </View>}
        {createStep===2&&<View style={s.card}><Text style={s.cardTitle}>Review your request</Text>
          <Text style={s.copy}>{mode==='single'?'Single delivery to '+(customer.name||'customer')+' · '+([customer.area,customer.block&&'Block '+customer.block].filter(Boolean).join(', ')||'address pending'):'Bulk delivery · '+bulk.length+' deliveries'}</Text>
          <Text style={s.copy}>{schedule==='instant'?'Instant':schedule==='same_day'?'Same day · '+kuwaitDate():'Scheduled · '+date}{schedule!=='instant'&&windowKey?' · '+windowKey.replace('|','–'):''}</Text>
          <Text style={s.fieldLabel}>PICKUP (YOUR SAVED ADDRESS)</Text><Text style={s.copy}>{profile.location_address||'Save your pickup address in Account first.'}</Text>
          <Text style={s.meta}>RABTA and vendor reference numbers are created when you submit. The delivery fee is locked at confirmation.</Text>
        </View>}
        <View style={s.row}>{createStep>0&&<Action label="Back" secondary onPress={()=>setCreateStep(createStep-1)}/>}{createStep<2?<Action label="Next" onPress={()=>{if(createStep===0&&mode==='single'&&(!customer.name.trim()||!customer.mobile.trim()||!customer.area.trim())){setError('Enter the customer name, mobile and delivery area first.');return;}setError('');setCreateStep(createStep+1);}}/>:<Action label={busy?'Submitting…':mode==='single'?'Create delivery request':'Create bulk delivery batch'} onPress={()=>void submitOrder()} disabled={busy}/>}</View>
      </>}
      {section==='orders'&&<><Text style={s.title}>My orders</Text><Text style={s.copy}>Review delivery progress, payment and cancellation.</Text><Field label="Search by RABTA or vendor reference" value={orderSearch} onChange={setOrderSearch}/><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>{(['all','waiting','onway','delivered','closed'] as const).map(v=><Action key={v} label={({all:'All',waiting:'Pending',onway:'On the way',delivered:'Delivered',closed:'Cancelled'})[v]} secondary={filter!==v} onPress={()=>setFilter(v)}/>)}</ScrollView>
        {visibleOrders.length===0?<View style={s.card}><Text style={s.copy}>No orders found for this filter.</Text></View>:groupedOrders.map(o=>{
          const m=orderMoney(o,walletHistory,charges);const note=returnRefundNote(o,m);
          const header=o.batch_id&&batchHeaderFor.get(o.id);
          return <View key={o.id}>
          {header&&<View style={[s.card,{marginBottom:0}]}><Text style={s.cardTitle}>Bulk {header.number||'batch'} · {header.count} orders</Text><Text style={s.status}>{BULK_LABEL[header.status as keyof typeof BULK_LABEL]}</Text></View>}
          <View style={s.card}><View style={s.row}><View style={{flex:1}}><Text style={s.cardTitle}>{vendorRef(o)}</Text><Text style={s.copy}>RABTA ref: {o.order_number}</Text></View><Text style={s.status}>{normStatus(o.status).replace(/_/g,' ')}</Text></View><Text style={s.copy}>{o.customer_name||'Customer'} · {o.customer_mobile||'No mobile'}</Text><Text style={s.copy}>{o.delivery_address}</Text><Text style={s.copy}>{o.schedule_type==='scheduled'?'Scheduled '+(o.scheduled_date??'')+' · ':o.schedule_type==='same_day'?'Same day · ':'Instant · '}{o.delivery_window_start??''} {o.delivery_window_end??''}</Text><View style={s.row}><Text style={s.fee}>{money(o.rabta_service_fee)}</Text><Text style={s.copy}>Payment: {String(o.payment_status||'unpaid').replace(/_/g,' ')}</Text></View>{(['awaiting_verification','pending_review'].includes(String(o.payment_status))||normStatus(o.status)==='awaiting_verification')&&<Text style={s.copy}>Awaiting RABTA confirmation of your transfer. The order is released to riders only after confirmation.</Text>}{!!note&&<Text style={s.copy}>{note}</Text>}{canPayOrder(o)&&<Action label={busyOrderIds.includes(o.id)?'Applying…':'Pay / apply available credit'} secondary onPress={()=>void payFromOrder(o)} disabled={busy||busyOrderIds.includes(o.id)}/>}{canCancelOrder(o)&&<Action label="Cancel order" danger onPress={()=>{setCancelTarget(o);setCancelReason('');}} disabled={busy}/>}</View></View>;})}
      </>}
      {section==='alerts'&&<><Action label="Back to Account" secondary onPress={()=>setSection('profile')}/><Text style={s.title}>Notifications</Text><Text style={s.copy}>Updates about your account and deliveries.</Text>{alerts.some(a=>!a.read_at)&&<Action label="Mark all as read" secondary onPress={()=>void markRead(null)} disabled={busy}/>}{alerts.length===0?<View style={s.card}><Text style={s.copy}>No alerts yet.</Text></View>:alerts.map(a=><Pressable key={a.id} onPress={()=>{if(!a.read_at)void markRead([a.id]);if(a.link_section&&['overview','create','orders','profile','finance','alerts'].includes(a.link_section))setSection(a.link_section as Section);}} style={[s.card,!a.read_at&&s.unread]}><Text style={s.cardTitle}>{a.title}</Text>{!!a.body&&<Text style={s.copy}>{a.body}</Text>}<Text style={s.meta}>{formatDateTime(a.created_at, getCurrentLanguage())}</Text></Pressable>)}</>}
      {section==='profile'&&<><Text style={s.title}>Account</Text><Text style={s.copy}>Manage your business details, pickup map, API access and settings.</Text><View style={s.row}><Action label="API integration" secondary onPress={()=>setSection('api')}/><Action label="Notifications" secondary onPress={()=>setSection('alerts')}/></View><Action label="Open wallet & payments" secondary onPress={()=>setSection('finance')}/><View style={s.card}><Text style={s.status}>Verification: {verificationInfo(profile).label}</Text><Text style={s.copy}>{verificationInfo(profile).message}</Text>{!!profile.contact_verification_note&&<Text style={s.copy}>RABTA review note: {profile.contact_verification_note}</Text>}<Field label="Business name" value={profile.business_name} onChange={v=>updateProfile('business_name',v)}/><Field label="Business mobile / WhatsApp" value={profile.mobile_number} onChange={v=>updateProfile('mobile_number',v)} keyboardType="phone-pad"/><View style={s.field}><Text style={s.fieldLabel}>Business category</Text><Pressable accessibilityRole="button" accessibilityState={{expanded:categoryOpen}} onPress={()=>setCategoryOpen(v=>!v)} style={s.input}><Text style={s.copy}>{profile.business_category||'Select business category'}</Text></Pressable>{categoryOpen&&<View style={s.card}>{BUSINESS_CATEGORIES.map(category=><Pressable key={category} onPress={()=>{setProfile(p=>({...p,business_category:category}));setCategoryOpen(false);}} style={s.historyRow}><Text style={s.copy}>{category}</Text></Pressable>)}</View>}</View><AddressAutocomplete label="Search pickup address in Kuwait" value={profile.location_address??''} placeholder="Type area, street or landmark" onChange={v=>setProfile(p=>({...p,location_address:v}))} onSelect={(result:KuwaitAddressResult)=>setProfile(p=>({...p,location_address:result.label,location_area:result.area||p.location_area,location_street:result.street||p.location_street,location_building:result.building||p.location_building,location_lat:result.lat,location_lng:result.lng}))}/><Field label="Pickup area" value={profile.location_area??''} onChange={v=>updateProfile('location_area',v)}/><Field label="Block" value={profile.location_block} onChange={v=>updateProfile('location_block',v)}/><Field label="Street" value={profile.location_street} onChange={v=>updateProfile('location_street',v)}/><Field label="Building" value={profile.location_building} onChange={v=>updateProfile('location_building',v)}/><Text style={s.fieldLabel}>PIN YOUR EXACT PICKUP LOCATION</Text><Text style={s.copy}>Use GPS while standing at your business, then verify or adjust the pin on the map. Save your profile to keep the coordinates.</Text><Action label={locationBusy?'Getting GPS location…':'Use current GPS location'} secondary onPress={()=>void useCurrentGpsLocation()} disabled={locationBusy}/><NativeRabtaOfferMap selectable height={230} showUserLocation={locationPermissionGranted} points={profile.location_lat!=null&&profile.location_lng!=null?[{lat:profile.location_lat,lng:profile.location_lng,label:'Business pickup',kind:'pickup'}]:[]} onSelect={(lat,lng)=>{setProfile(p=>({...p,location_lat:lat,location_lng:lng}));setLocationAccuracy(null);}}/><Text style={s.meta}>{profile.location_lat!=null&&profile.location_lng!=null?'Pickup pin: '+profile.location_lat.toFixed(6)+', '+profile.location_lng.toFixed(6)+(locationAccuracy!=null?' · GPS accuracy ±'+Math.round(locationAccuracy)+' m':''):'No exact map pin selected yet'}</Text><Field label="Pickup instructions" value={profile.pickup_instructions} onChange={v=>updateProfile('pickup_instructions',v)} multiline/><Action label={busy?'Saving…':'Save business profile'} onPress={()=>void saveProfile()} disabled={busy}/><Action label="Notifications" secondary onPress={()=>setSection('alerts')}/>
<View style={s.card}><Text style={s.cardTitle}>RABTA Support</Text><Text style={s.copy}>{supportSettings.support_message_en||'Contact RABTA if you need assistance with your business account, orders or payments.'}</Text>{!!supportSettings.support_hours_en&&<Text style={s.copy}>Support hours: {supportSettings.support_hours_en}</Text>}<View style={s.row}>{!!supportSettings.support_whatsapp&&<Action label="WhatsApp support" secondary onPress={()=>void Linking.openURL('https://wa.me/'+supportSettings.support_whatsapp+'?text='+encodeURIComponent('Hello RABTA Support, I need help with my vendor account.')).catch(()=>alertAr('Unable to open WhatsApp','Please check that WhatsApp is installed.'))}/>}{!!supportSettings.support_email&&<Action label="Email support" secondary onPress={()=>void Linking.openURL('mailto:'+supportSettings.support_email+'?subject='+encodeURIComponent('RABTA Vendor Support')).catch(()=>alertAr('Unable to open email','Please check your email app.'))}/>}</View>{!supportSettings.support_whatsapp&&!supportSettings.support_email&&<Text style={s.copy}>Support contact details will appear here when configured by an authorized administrator.</Text>}</View><Action label="Sign out" danger onPress={onSignOut}/></View></>}
      {section==='finance'&&<><Text style={s.title}>Wallet</Text><View style={s.card}><Text style={s.copy}>Available credit</Text><Text style={s.balance}>{walletBalance.toFixed(3)} KWD</Text><Text style={s.copy}>Cancellation and refund credit is applied automatically to eligible delivery charges.</Text></View>
        <View style={s.card}><Text style={s.cardTitle}>Transactions</Text><Text style={s.copy}>Tap an entry for order and payment details. Green amounts are credits added to your wallet; the others are charges or payments you made.</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>{LEDGER_FILTERS.map(f=><Action key={f.key} label={f.label} secondary={ledgerFilter!==f.key} onPress={()=>setLedgerFilter(f.key)}/>)}</ScrollView>
        {(()=>{const all=buildLedger({orders:orders as any[],walletHistory,payments,charges,vendorRef:o=>vendorRef(o as Order)});const items=filterLedger(all,ledgerFilter);return items.length?items.map(item=>{const st=item.kind==='payment'?paymentStatusLabel(item.status):null;return <Pressable key={item.id} accessibilityRole="button" onPress={()=>setExpandedHistory(expandedHistory===item.id?null:item.id)} style={s.historyRow}><View style={{flex:1}}><Text style={s.copy}>{item.title}</Text><Text style={s.meta}>{item.kind.toUpperCase()} · {item.date?formatDateTime(String(item.date), getCurrentLanguage()):''}</Text>{!!st&&<Text style={s.meta}>{st.label}</Text>}{expandedHistory===item.id&&<View style={{marginTop:8}}>{visibleDetails(item.details).map(([k,v])=><Text key={k} style={s.meta}>{k}: {v}</Text>)}</View>}</View><Text style={[s.fee,{writingDirection:'ltr'}]}>{item.signed>0?'+':item.signed<0?'−':''}{fmtKwd(item.amount)}</Text></Pressable>;}):<Text style={s.copy}>No transactions for this filter yet.</Text>;})()}
        </View>
      </>}
      {section==='api'&&<><Action label="Back to Account" secondary onPress={()=>setSection('profile')}/><Text style={s.title}>API Integration</Text><Text style={s.copy}>Connect your e-commerce website to RABTA. API order intake is not yet activated.</Text>{apiBusy&&!apiData?<ActivityIndicator color={C.green}/>:!apiData?.account?<View style={s.card}><Text style={s.cardTitle}>Request API access</Text><Text style={s.copy}>Submit your request for Owner/Admin review.</Text><Action label="Request API access" onPress={()=>void runApi({action:'vendor_request_access'},'API access request submitted.')} disabled={apiBusy}/></View>:<>{(()=>{const info=apiStatusInfo(apiData.account.status,!!apiData.global_enabled);return <View style={s.card}><Text style={s.cardTitle}>Integration status: {info.label}</Text><Text style={s.copy}>{info.message}</Text><Text style={s.copy}>Billing status: Not activated</Text><Text style={s.copy}>No upfront API wallet top-up is required. Checkout-based billing and insufficient-balance handling will be enabled only after the e-commerce payment integration is verified.</Text>{!apiData.global_enabled&&<Text style={s.fieldError}>The Platform Owner has disabled Vendor API credentials globally.</Text>}</View>;})()}{apiData.account.status==='active'&&<View style={s.card}><Text style={s.cardTitle}>API credentials</Text><Field label="Integration name" value={apiLabel} onChange={setApiLabel}/><Action label="Generate API key" onPress={()=>void runApi({action:'vendor_issue_credential',label:apiLabel},'API key generated.')} disabled={apiBusy||!apiData.global_enabled}/>{!!apiSecret&&<View><Text style={s.copy}>Copy this key now. It will not be shown again.</Text><Text selectable style={s.copy}>{apiSecret}</Text><Action label="Hide key" secondary onPress={()=>setApiSecret('')}/></View>}{(apiData.credentials??[]).map((x:any)=><View key={x.id} style={s.historyRow}><Text style={s.copy}>{x.label} · {x.key_prefix}… · {x.status}</Text>{x.status==='active'&&<Action label="Revoke" danger onPress={()=>void runApi({action:'vendor_revoke_credential',credential_id:x.id},'API credential revoked.')}/>}</View>)}</View>}{apiData.account.status!=='revoked'&&<View style={s.card}><Text style={s.cardTitle}>Order status webhooks</Text><Field label="HTTPS endpoint" value={apiEndpoint} onChange={setApiEndpoint} placeholder="https://your-store.example/rabta-webhook"/><Action label="Save webhook for review" onPress={()=>void runApi({action:'vendor_save_webhook',endpoint_url:apiEndpoint,subscribed_events:['order.created','order.status_changed','order.cancelled','order.returned']},'Webhook submitted for review.')} disabled={apiBusy||apiData.account.status!=='active'}/>{(apiData.webhooks??[]).map((x:any)=><Text key={x.id} style={s.copy}>{x.endpoint_url} · {x.status}</Text>)}</View>}</>}</>}
    </ScrollView>
    <Tabs value={section} onPick={setSection}/>
    {pending&&pending.due>0.0004&&<View style={s.scrim}><View style={s.modal}><Text style={s.cardTitle}>Pay to send your request</Text><Text style={s.balance}>{pending.due.toFixed(3)} KWD</Text><Text style={s.copy}>{pending.count>1?'For '+pending.count+' deliveries':'For this delivery'}, after your available credit.</Text>{account&&<Text style={[s.copy,{writingDirection:'ltr',textAlign:'left'}]}>Transfer to: {String(account.account_holder_name??account.account_label??'RABTA')} · {String(account.iban??account.wamd_number??'')}</Text>}<Field label="Transaction reference" value={paymentReference} onChange={setPaymentReference}/><Text style={s.copy}>Your request is created when you send this. Riders see it only after RABTA confirms the transfer.</Text><Action label="Send request" onPress={()=>void sendPendingPayment()} disabled={busy}/><Action label="Back" secondary onPress={()=>{if(!busy){setPending(null);setPaymentReference('');}}} disabled={busy}/></View></View>}
    {payTarget&&<View style={s.scrim}><View style={s.modal}><Text style={s.cardTitle}>Complete order payment</Text><Text style={s.balance}>{payTarget.amount.toFixed(3)} KWD</Text>{account&&<Text style={s.copy}>Transfer to: {String(account.account_holder_name??account.account_label??'RABTA')} · {String(account.iban??account.wamd_number??'')}</Text>}<Field label="Amount" value={paymentAmount||payTarget.amount.toFixed(3)} onChange={setPaymentAmount} keyboardType="numeric"/><Field label="Transaction reference" value={paymentReference} onChange={setPaymentReference}/><Text style={s.copy}>Payment remains pending until RABTA verifies the transfer.</Text><Action label="Send payment details" onPress={()=>void sendPayment()} disabled={busy}/><Action label="Pay later" secondary onPress={()=>setPayTarget(null)} disabled={busy}/></View></View>}
    {cancelTarget&&<View style={s.scrim}><View style={s.modal}><Text style={s.cardTitle}>Cancel order {vendorRef(cancelTarget)} ({cancelTarget.order_number})?</Text><Text style={s.copy}>{cancelTarget.status==='assigned'?'A rider has accepted this order; a cancellation charge may apply.':'No rider has accepted it yet, so there may be no charge.'}</Text>{Number(cancelTarget.credit_applied??0)>0&&<Text style={s.copy}>Credit applied: {Number(cancelTarget.credit_applied).toFixed(3)} KWD. Refund is subject to applicable cancellation charges.</Text>}<Field label="Reason (at least 5 characters)" value={cancelReason} onChange={setCancelReason} multiline/><Action label="Confirm cancellation" danger onPress={()=>void cancelOrder(cancelTarget)} disabled={busy}/><Action label="Keep order" secondary onPress={()=>setCancelTarget(null)} disabled={busy}/></View></View>}
  </View>;
}

const createVendorStyles = (isDark: boolean, isRTL = false) => {
 const C = isDark ? DARK_C : LIGHT_C;
 return StyleSheet.create({
 root:{flex:1,backgroundColor:C.bg,direction:isRTL?'rtl':'ltr'},header:{backgroundColor:C.green,paddingHorizontal:20,paddingTop:48,paddingBottom:17,flexDirection:isRTL?'row-reverse':'row',justifyContent:'space-between',alignItems:'center'},brand:{fontSize:25,fontWeight:'900',letterSpacing:3,color:C.white},subtitle:{fontSize:10,fontWeight:'800',letterSpacing:2,color:'#D5E8DD',marginTop:3},signOut:{borderWidth:1,borderColor:'#78978C',borderRadius:10,paddingHorizontal:13,paddingVertical:9},signOutText:{color:C.white,fontWeight:'700'},tabs:{flexDirection:isRTL?'row-reverse':'row',backgroundColor:C.white,borderTopWidth:1,borderTopColor:C.line,paddingTop:5,paddingBottom:8,elevation:10},tab:{flex:1,minWidth:0,alignItems:'center',justifyContent:'center',paddingHorizontal:2,paddingVertical:5},tabIcon:{fontSize:18,lineHeight:21,color:C.muted,fontWeight:'700',marginBottom:1},tabIndicator:{width:18,height:3,borderRadius:2,backgroundColor:C.green,marginTop:5},tabText:{fontSize:10,color:C.muted,fontWeight:'700'},tabTextActive:{color:C.green,fontWeight:'900'},content:{padding:16,paddingBottom:50,gap:12,direction:isRTL?'rtl':'ltr'},center:{flex:1,alignItems:'center',justifyContent:'center',backgroundColor:C.bg},eyebrow:{fontSize:11,fontWeight:'800',letterSpacing:1.8,color:C.green},title:{fontSize:25,fontWeight:'800',color:C.ink,marginTop:5,textAlign:isRTL?'right':'left',writingDirection:isRTL?'rtl':'ltr'},copy:{fontSize:13,color:C.muted,marginTop:6,lineHeight:19,textAlign:isRTL?'right':'left',writingDirection:isRTL?'rtl':'ltr'},stats:{flexDirection:isRTL?'row-reverse':'row',flexWrap:'wrap',gap:10,marginTop:15},stat:{flexGrow:1,width:'46%',backgroundColor:C.white,borderRadius:14,padding:15,borderWidth:1,borderColor:C.line},number:{fontSize:25,fontWeight:'900',color:C.green},statLabel:{fontSize:12,color:C.muted,marginTop:4,textAlign:isRTL?'right':'left',writingDirection:isRTL?'rtl':'ltr'},statHint:{fontSize:10,color:C.green,fontWeight:'800',marginTop:8},card:{backgroundColor:C.white,padding:15,borderRadius:14,borderWidth:1,borderColor:C.line,marginTop:8},cardTitle:{fontSize:16,fontWeight:'800',color:C.ink,textAlign:isRTL?'right':'left',writingDirection:isRTL?'rtl':'ltr'},balance:{fontSize:27,fontWeight:'900',color:C.green,marginTop:8},row:{flexDirection:isRTL?'row-reverse':'row',flexWrap:'wrap',alignItems:'center',gap:8,marginTop:9},field:{marginTop:12},fieldLabel:{fontSize:12,fontWeight:'700',color:isDark?'#B5C2B9':'#4E5B53',marginBottom:6,textAlign:isRTL?'right':'left',writingDirection:isRTL?'rtl':'ltr'},input:{borderWidth:1,borderColor:isDark?'#40564A':'#D8E0D9',borderRadius:10,paddingHorizontal:12,paddingVertical:11,color:C.ink,textAlign:isRTL?'right':'left',writingDirection:isRTL?'rtl':'ltr',backgroundColor:isDark?'#111D17':'#FCFDFC',fontSize:14},multiline:{minHeight:76,textAlignVertical:'top'},action:{backgroundColor:C.green,borderRadius:10,paddingHorizontal:14,paddingVertical:12,alignItems:'center',justifyContent:'center',marginTop:10,flexGrow:1},actionText:{color:C.white,fontSize:12,fontWeight:'800'},secondary:{backgroundColor:isDark?'#263B30':'#E9F0EB',borderWidth:1,borderColor:isDark?'#40564A':'#C9D9CE'},secondaryText:{color:C.green},danger:{backgroundColor:'#A83228'},disabled:{opacity:0.45},status:{color:C.green,fontSize:12,fontWeight:'800',textTransform:'capitalize',marginTop:8},fee:{color:C.green,fontWeight:'800',fontSize:12},meta:{fontSize:11,color:isDark?'#91A196':'#87918A',marginTop:4},fieldError:{color:C.red},error:{color:C.red,backgroundColor:isDark?'#3A211F':'#FCECEB',padding:10,marginHorizontal:12,marginTop:8,borderRadius:9,fontSize:12},notice:{color:C.green,backgroundColor:isDark?'#20392B':'#E7F1EA',padding:10,marginHorizontal:12,marginTop:8,borderRadius:9,fontSize:12},choice:{padding:12,borderWidth:1,borderColor:C.line,borderRadius:9,marginTop:7},choiceSelected:{borderColor:C.green,backgroundColor:isDark?'#263B30':'#EAF2EC'},choiceText:{color:C.ink,fontSize:13,fontWeight:'600'},unread:{borderColor:isDark?'#527B62':'#8CB39B',borderLeftWidth:4},historyRow:{flexDirection:isRTL?'row-reverse':'row',justifyContent:'space-between',alignItems:'center',paddingVertical:8,borderBottomWidth:1,borderBottomColor:isDark?'#2C3D33':'#EEF1ED'},scrim:{position:'absolute',top:0,bottom:0,left:0,right:0,backgroundColor:'rgba(0,0,0,0.52)',justifyContent:'center',padding:18},modal:{backgroundColor:C.white,borderRadius:18,padding:18,maxHeight:'90%'},
 hero:{backgroundColor:isDark?'#252B52':'#3949D8',borderRadius:24,padding:20,gap:10,marginBottom:14},
 heroKicker:{color:'#C9D0FF',fontSize:11,fontWeight:'800',letterSpacing:2},
 heroTitle:{color:'#FFFFFF',fontSize:22,fontWeight:'900'},
 heroButton:{backgroundColor:'#FFFFFF',borderRadius:14,height:48,alignItems:'center',justifyContent:'center'},
 heroButtonText:{color:'#2430A0',fontWeight:'800',fontSize:15},
 bell:{width:42,height:42,borderRadius:14,borderWidth:1,borderColor:'rgba(255,255,255,0.5)',alignItems:'center',justifyContent:'center'},
 bellGlyph:{fontSize:19},
 bellDot:{position:'absolute',top:7,right:7,width:9,height:9,borderRadius:5,backgroundColor:'#FFB020'},
 stepper:{flexDirection:'row',gap:6,marginBottom:12},
 stepPill:{flex:1,borderRadius:12,borderWidth:1,borderColor:C.line,paddingVertical:9,alignItems:'center',backgroundColor:C.white},
 stepPillOn:{backgroundColor:isDark?'#252B52':'#3949D8',borderColor:isDark?'#252B52':'#3949D8'},
 stepPillDone:{borderColor:C.green},
 stepText:{fontSize:11,fontWeight:'700',color:C.muted},
 stepTextOn:{color:'#FFFFFF'},
 });
};