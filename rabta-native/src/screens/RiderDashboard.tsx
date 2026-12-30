import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Notifications from 'expo-notifications';
import type { DevicePushToken } from 'expo-notifications';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
  View,
} from 'react-native';
import { supabase } from '../lib/supabase';
import RiderOfferMap from '../components/RiderOfferMap';
import { createDebouncer, createSingleFlight } from '../lib/refreshScheduler';
import { emptyOffersReason } from '../lib/riderOffers';
import { createEvidenceMemory, createPendingUploadMemory, evidenceKey as makeEvidenceKey, isNetworkFailure } from '../lib/riderEvidence';
import { readLocalFileBytes } from '../lib/readLocalFile';
import { AvailabilityPending, createAvailabilityToggle, toggleLabel } from '../lib/riderAvailability';
import HeaderControls from '../components/HeaderControls';
import { useRabtaPreferences, getCurrentLanguage } from '../lib/preferences';
import { formatDateTime, formatDate } from '../lib/format';
import { createStageTimer, createTtlCache, StageTimer } from '../lib/riderDiagnostics';
import { classifyFix, describeLocationFailure, kindFromServerMessage, parseGeofenceMessage, pickBestFix, allowsCustomerCare, DEFAULT_MAX_ACCURACY_M, LocationFailureKind } from '../lib/riderLocation';
import { changedProfileFields, filterNationalities, isProfileComplete, nationalityLabel } from '../lib/riderProfile';
import { RABTA_COLORS } from '../lib/designTokens';
import { configureNotificationHandler, ensureAndroidChannel, registerRiderPush, unregisterRiderPush } from '../lib/riderPush';
import { createHandledTracker, parsePushData, routeForPush } from '../lib/pushRouting';
import { getRiderTrackingPermissions, requestRiderLocationAndActivity, startRiderBackgroundLocation, stopRiderBackgroundLocation, watchRiderMotionActivity } from '../lib/riderTracking';

// Show both references: RABTA (RBT-00001) and the vendor's own (PP-00001).
// Admin settings change rarely and the server re-checks every rule, so a short cache removes two round trips from each pickup/drop-off.
const SETTINGS_TTL_MS = 5 * 60 * 1000;
const evidenceRequiredCache = createTtlCache<boolean>(SETTINGS_TTL_MS);
const maxAccuracyCache = createTtlCache<number>(SETTINGS_TTL_MS);

function refLabel(rbt?: string | null, vendorRef?: string | null) {
  return [rbt, vendorRef].filter(Boolean).join(' · ');
}

type Props = {
  canAcceptTasks: boolean;
  onSignOut?: () => void;
};

type Stop = {
  order_id: string;
  order_number: string;
  vendor_order_number?: string | null;
  customer_name: string;
  delivery_address: string;
  delivery_lat: number | null;
  delivery_lng: number | null;
  distance_km: number | null;
  eta_minutes: number | null;
  service_fee: number | null;
  vendor_service_fee?: number | null;
  rider_pay?: number | null;
};

type AvailableTask = {
  task_type: 'single' | 'batch';
  task_key: string;
  vendor_name?: string | null;
  vendor_number?: string | null;
  rider_pay?: number | null;
  order_id?: string;
  order_number?: string;
  vendor_order_number?: string | null;
  batch_number?: string | null;
  pickup_address: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  customer_name?: string;
  delivery_address?: string;
  delivery_lat?: number | null;
  delivery_lng?: number | null;
  distance_km?: number | null;
  eta_minutes?: number | null;
  service_fee?: number | null;
  schedule_type: string;
  scheduled_date: string | null;
  window_start: string | null;
  window_end: string | null;
  created_at: string;
  orders?: Stop[];
  routeOrder?: Stop[];
  roadKm?: number | null;
  roadMinutes?: number | null;
};

type ActiveTask = {
  id: string;
  task_type: string;
  status: string;
  accepted_at: string;
  batch_id: string | null;
};

type TaskStop = {
  id: string;
  order_id: string;
  stop_sequence: number;
  stop_status: string;
  order?: {
    order_number: string;
    vendor_order_number?: string | null;
    customer_name: string;
    delivery_address: string;
    delivery_lat?: number | null;
    delivery_lng?: number | null;
    vendor_serial?: number | null;
  };
};

type HistoryTask = {
  id: string;
  task_type: string;
  status: string;
  accepted_at: string;
  delivered_at: string | null;
};

type Tab = 'available' | 'active' | 'history' | 'earnings' | 'help' | 'profile' | 'alerts';


const ARABIC_COPY: Record<string, string> = {
  'RIDER APP':'تطبيق السائق',
  'Current':'الحالية','Your earnings':'أرباحك','Distance':'المسافة','Orders':'الطلبات',
  'Waiting for approval':'بانتظار الاعتماد',
  'Approved riders can accept jobs. You can browse in the meantime.':'يمكن للسائقين المعتمدين قبول المهام. يمكنك التصفح في الوقت الحالي.',
  'Resume current delivery':'متابعة التوصيل الحالي','IN PROGRESS':'قيد التنفيذ','Help & training':'المساعدة والتدريب',
  'Instant':'فوري','Same day':'في اليوم نفسه','Recent earnings':'آخر الأرباح','No earnings recorded yet.':'لا توجد أرباح مسجلة بعد.',
  'Open help articles, training guides and support contacts.':'افتح مقالات المساعدة وأدلة التدريب وجهات الدعم.',
  'Packages':'الطرود','Pickup stage':'مرحلة الاستلام','Delivery stage':'مرحلة التوصيل',
  'PICKUP':'الاستلام',
  'DELIVERY':'التوصيل',
  'No active delivery':'لا توجد مهمة توصيل نشطة',
  'Your active delivery':'مهمة التوصيل الحالية',
  'DELIVERY STOPS':'محطات التوصيل',
  'Confirm pickup':'تأكيد الاستلام',
  'Mark delivered':'تأكيد التسليم',
  'Skip pickup':'تخطي الاستلام',
  'ACTIVE DELIVERY · CONTINUE':'التوصيل النشط · متابعة',
  'Return to delivery workflow →':'العودة إلى سير التوصيل ←',
  'No available deliveries':'لا توجد طلبات توصيل متاحة',
  'You are online. You can receive eligible offers.':'أنت متصل. يمكنك استقبال العروض المؤهلة.',
  'You are offline. New delivery offers are paused.':'أنت غير متصل. عروض التوصيل الجديدة متوقفة.',
  'New delivery opportunities will appear here.':'ستظهر فرص التوصيل الجديدة هنا.',
  'My earnings & payouts':'أرباحي والمدفوعات',
  'REQUEST A WITHDRAWAL':'طلب سحب',
  'PAYOUT HISTORY':'سجل المدفوعات',
  'No payout records yet.':'لا توجد سجلات مدفوعات بعد.',
  'Personal & vehicle profile':'الملف الشخصي والمركبة',
  'Profile':'الملف الشخصي',
  'Keep your personal and vehicle information accurate so RABTA can identify and contact you.':'يرجى التأكد من دقة بياناتك الشخصية وبيانات المركبة حتى تتمكن ربط من التحقق من هويتك والتواصل معك.',
  'VEHICLE TYPE':'نوع المركبة',
  'Compliance documents':'مستندات التحقق',
  'Upload clear images of both sides of your Civil ID and a current profile photo. Documents are stored privately for authorized compliance review.':'ارفع صورًا واضحة لوجهي البطاقة المدنية وصورة شخصية حديثة. تُحفظ المستندات بشكل خاص لمراجعتها من فريق الامتثال المخوّل.',
  'Account details':'تفاصيل الحساب',
  'Payouts':'المدفوعات',
  'Manage the bank or WAMD destination used for rider payouts.':'إدارة الحساب البنكي أو وجهة وامض المستخدمة لتحويل مستحقات السائق.',
  'PAYOUT METHOD':'طريقة الدفع',
  'ACCOUNT HOLDER':'صاحب الحساب',
  'WAMD NUMBER':'رقم وامض',
  'BANK NAME':'اسم البنك',
  'IBAN':'الآيبان',
  'Sign out':'تسجيل الخروج',
  'Notifications':'الإشعارات',
  'Mark all as read':'تحديد الكل كمقروء',
  'No notifications yet.':'لا توجد إشعارات حتى الآن.',
  'Home':'الرئيسية',
  'Jobs':'المهام',
  'History':'السجل',
  'Earnings':'الأرباح',
  'Help':'المساعدة',
  'Account':'الحساب',
  'Available balance:':'الرصيد المتاح:',
  'AVAILABLE BALANCE':'الرصيد المتاح',
  'Processing · ':'قيد المعالجة · ',
  'Awaiting approval · ':'بانتظار الموافقة · ',
  'Awaiting approval':'بانتظار الموافقة',
  'Total paid':'إجمالي المدفوع',
  'Lifetime earnings':'إجمالي الأرباح',
  'Reserved / processing:':'محجوز / قيد المعالجة:',
  'Total paid:':'إجمالي المدفوع:',
  'Amount in KWD':'المبلغ بالدينار الكويتي',
  'Submit withdrawal request':'إرسال طلب السحب',
  'Full name':'الاسم الكامل',
  'CIVIL ID NUMBER':'رقم البطاقة المدنية',
  'NATIONALITY':'الجنسية',
  'WHATSAPP NUMBER':'رقم واتساب',
  'VEHICLE REGISTRATION NUMBER':'رقم تسجيل المركبة',
  'Car':'سيارة',
  'Bike':'دراجة',
  'Uploaded ✓':'تم الرفع ✓',
  'Not uploaded':'لم يتم الرفع',
  'Replace':'استبدال',
  'Upload':'رفع',
  'Civil ID front':'الوجه الأمامي للبطاقة المدنية',
  'Civil ID back':'الوجه الخلفي للبطاقة المدنية',
  'Rider profile photo':'الصورة الشخصية للسائق',
  'Save profile':'حفظ الملف الشخصي',
  'Save account details':'حفظ تفاصيل الحساب',
  'Save':'حفظ',
  'Saving…':'جارٍ الحفظ…',
  'Please wait…':'يرجى الانتظار…',
  'Account preferences':'تفضيلات الحساب',
  'Back':'رجوع',
  'pending':'قيد الانتظار',
  'approved':'معتمد',
  'rejected':'مرفوض',
  'unsubmitted':'لم يتم التقديم',
  'not submitted':'لم يتم التقديم',
  'submitted':'تم التقديم',
  'accepted':'مقبول',
  'picked_up':'تم الاستلام',
  'picked up':'تم الاستلام',
  'in_progress':'قيد التنفيذ',
  'in progress':'قيد التنفيذ',
  'review_required':'يتطلب المراجعة',
  'review required':'يتطلب المراجعة',
  'delivered':'تم التسليم',
  'returned':'تم الإرجاع',
  'cancelled':'ملغي',
  'Task accepted successfully.':'تم قبول المهمة بنجاح.',
  'Task updated successfully.':'تم تحديث المهمة بنجاح.',
  'No completed task history yet.':'لا يوجد سجل للمهام المكتملة بعد.',
  'Completed deliveries will appear below.':'ستظهر عمليات التوصيل المكتملة أدناه.',
  'Active task':'مهمة نشطة',
  'Bulk delivery':'توصيل جماعي',
  'Delivery task':'مهمة توصيل',
  'Available deliveries':'طلبات التوصيل المتاحة',
  'Please sign in again.':'يرجى تسجيل الدخول مرة أخرى.',
  'Ready to save':'جاهز للحفظ',
  'Profile photo':'الصورة الشخصية',
  'Add ':'إضافة ',
  'Take a new photo or choose an existing image.':'التقط صورة جديدة أو اختر صورة موجودة.',
  'Take photo':'التقاط صورة',
  'Choose image':'اختيار صورة',
  'Camera permission is required to take this photo.':'يلزم السماح باستخدام الكاميرا لالتقاط هذه الصورة.',
  'Photo library permission is required.':'يلزم السماح بالوصول إلى مكتبة الصور.',
  'The selected image could not be read. Please try again.':'تعذرت قراءة الصورة المحددة. يرجى المحاولة مرة أخرى.',
  'Image selected. Press Save to securely update your compliance documents.':'تم اختيار الصورة. اضغط حفظ لتحديث مستندات التحقق بشكل آمن.',
  'Personal and vehicle details saved.':'تم حفظ البيانات الشخصية وبيانات المركبة.',
  'Compliance documents saved securely.':'تم حفظ مستندات التحقق بشكل آمن.',
  'Payout account details saved. Changes remain subject to verification.':'تم حفظ بيانات حساب الدفع. وتظل التغييرات خاضعة للتحقق.',
  'Enter the account holder name and WAMD number before saving.':'أدخل اسم صاحب الحساب ورقم وامض قبل الحفظ.',
  'Enter the account holder name, bank name and IBAN before saving.':'أدخل اسم صاحب الحساب واسم البنك ورقم الآيبان قبل الحفظ.',
  'Enter a valid withdrawal amount.':'أدخل مبلغ سحب صحيحًا.',
  'Withdrawal request submitted.':'تم إرسال طلب السحب.',
  'Your Rider account must be approved before accepting deliveries.':'يجب اعتماد حساب السائق قبل قبول طلبات التوصيل.',
  'Complete your active task before accepting another.':'أكمل مهمتك النشطة قبل قبول مهمة أخرى.',
  'Confirm task acceptance':'تأكيد قبول المهمة',
  'By accepting, you commit to completing this delivery or every delivery in the batch. You cannot cancel an accepted task yourself. Emergencies require RABTA platform review and approval. Do you agree?':'بقبولك المهمة، فإنك تلتزم بإكمال هذا التوصيل أو جميع عمليات التوصيل ضمن المجموعة. لا يمكنك إلغاء المهمة المقبولة بنفسك. تتطلب الحالات الطارئة مراجعة وموافقة منصة ربط. هل توافق؟',
  'Go back':'رجوع',
  'I agree and accept':'أوافق وأقبل',
  'The delivery order ID is missing.':'معرّف طلب التوصيل غير موجود.',
  'This batch has no delivery stops.':'لا تحتوي هذه المجموعة على محطات توصيل.',
  'Every batch destination needs a map location before acceptance.':'يجب تحديد موقع على الخريطة لكل وجهة في المجموعة قبل القبول.',
  'Single delivery':'توصيل فردي',
  'Distance pending':'المسافة قيد الحساب',
  'Vendor pickup':'استلام من المتجر',
  'Customer delivery':'توصيل للعميل',
  'Delivery stop ':'محطة التوصيل ',
  'Address unavailable':'العنوان غير متاح',
  'Date pending':'التاريخ قيد التحديد',
  'Instant / same-day delivery':'توصيل فوري / في اليوم نفسه',
  'Please wait...':'يرجى الانتظار...',
  'Accept delivery':'قبول التوصيل',
  'Start delivery':'بدء التوصيل',
  'Confirm package pickup':'تأكيد استلام الطرد',
  'this package':'هذه الشحنة',
  'Package pickup confirmed.':'تم تأكيد استلام الطرد.',
  'Vendor has no order':'لا يوجد طلب لدى المتجر',
  'Wrong order supplied':'تم تسليم طلب غير صحيح',
  'Vendor gave incorrect address':'قدم المتجر عنوانًا غير صحيح',
  'Vendor refuses to release order':'يرفض المتجر تسليم الطلب',
  'Vendor is closed':'المتجر مغلق',
  'Order already picked up':'تم استلام الطلب مسبقًا',
  'Vendor mistreatment':'سوء معاملة من المتجر',
  'Unsafe pickup situation':'ظروف استلام غير آمنة',
  'Vehicle breakdown':'تعطل المركبة',
  'Accident/emergency':'حادث / حالة طارئة',
  'Other':'أخرى',
  'Why are you skipping this pickup?':'لماذا تريد تخطي عملية الاستلام؟',
  'Select the reason that best describes the situation.':'اختر السبب الذي يصف الحالة بشكل أفضل.',
  'Pickup skip request recorded.':'تم تسجيل طلب تخطي الاستلام.',
  'Confirm delivery':'تأكيد التوصيل',
  'Delivered successfully':'تم التسليم بنجاح',
  'Delivery completion recorded.':'تم تسجيل إكمال التوصيل.',
  'Open your active delivery workflow':'فتح سير مهمة التوصيل النشطة',
  'Open notifications':'فتح الإشعارات',
  'Training guides will appear here when published by RABTA.':'ستظهر أدلة التدريب هنا عند نشرها من ربط.',
  'Support hours: ':'ساعات الدعم: ',
  'Hello RABTA Support, I need help with my rider account.':'مرحبًا فريق دعم ربط، أحتاج إلى المساعدة بشأن حساب السائق.',
  'Could not open WhatsApp on this device.':'تعذر فتح واتساب على هذا الجهاز.',
  'WhatsApp support':'دعم واتساب',
  'RABTA Rider Support':'دعم سائقي ربط',
  'Could not open your email app.':'تعذر فتح تطبيق البريد الإلكتروني.',
  'Email support':'دعم البريد الإلكتروني',
  'RABTA support contact details will appear here when configured by an authorized administrator.':'ستظهر بيانات التواصل مع دعم ربط هنا بعد إعدادها من مسؤول مخوّل.',
  'Your account is awaiting approval. You may browse available deliveries, but cannot accept tasks yet.':'حسابك بانتظار الاعتماد. يمكنك تصفح طلبات التوصيل المتاحة، لكن لا يمكنك قبول المهام حتى الآن.',
  'Accepted:':'تاريخ القبول:',
  'Delivered:':'تاريخ التسليم:',
  'Stop ':'المحطة ',
  'Order ':'الطلب ',
  'Distance:':'المسافة:',
  'New delivery opportunities':'فرص توصيل جديدة',
  'New delivery opportunity':'فرصة توصيل جديدة',
  'A new order has entered the RABTA delivery queue. Open the app to check availability.':'تمت إضافة طلب جديد إلى قائمة توصيل ربط. افتح التطبيق للتحقق من توفره.',
  'Have you successfully delivered ':'هل أكملت تسليم ',
  ' to the customer?':' إلى العميل بنجاح؟',
  'No active task':'لا توجد مهمة نشطة',
  'Accepted deliveries will appear here.':'ستظهر عمليات التوصيل المقبولة هنا.',
  'Delivery stop':'محطة التوصيل',
  'Cancel':'إلغاء',
  'RABTA update':'تحديث من ربط',
  'Back to previous section':'العودة إلى القسم السابق',
  'FULL NAME':'الاسم الكامل',
  'Delivery':'التوصيل',
  'View':'عرض',
  'details':'التفاصيل',
  'delivery stops':'محطات التوصيل',
  'Scheduled: ':'مجدول: ',
  'Delivery window: ':'فترة التوصيل: ',
  'To pickup: ':'إلى موقع الاستلام: ',
  'Delivery is in progress. Complete each stop using the delivery workflow.':'عملية التوصيل قيد التنفيذ. أكمل كل محطة باستخدام خطوات التوصيل.',
  'Have you collected ':'هل استلمت ',
  ' from the vendor?':' من المتجر؟',
  'Your Rider account is awaiting approval.':'حساب السائق الخاص بك بانتظار الاعتماد.',

  'Accept order':'قبول الطلب',
  'Bulk order':'طلب جماعي',
  'orders':'طلبات',
  'Vendor details':'بيانات المتجر',
  'Call vendor':'اتصال بالمتجر',
  'WhatsApp vendor':'واتساب المتجر',
  'Navigate to pickup':'التنقل إلى موقع الاستلام',
  'Packages to collect':'الطرود المطلوب استلامها',
  'collected':'تم استلامها',
  'Pick up':'استلام',
  'Skip / report issue':'تخطي / الإبلاغ عن مشكلة',
  'Pickup confirmed':'تم تأكيد الاستلام',
  'Reported / skipped':'تم الإبلاغ / التخطي',
  'Collect from vendor':'استلام من المتجر',
  'Deliver orders':'توصيل الطلبات',
  'Start deliveries':'بدء التوصيل',
  'Drop off':'تسليم',
  'Report issue / request assistance':'الإبلاغ عن مشكلة / طلب المساعدة',
  'Customer details':'بيانات العميل',
  'Call customer':'اتصال بالعميل',
  'WhatsApp customer':'واتساب العميل',
  'Navigate to customer':'التنقل إلى العميل',
  'Contact Customer Care':'التواصل مع خدمة العملاء',
  'Customer contact is available after the pickup stage is resolved.':'تتوفر بيانات العميل بعد إكمال مرحلة الاستلام.',
  'This will pause the task and send it to RABTA for review.':'سيتم إيقاف المهمة مؤقتًا وإرسالها إلى ربط للمراجعة.',
  'Task sent to RABTA for review.':'تم إرسال المهمة إلى ربط للمراجعة.',
  'No packages remain for delivery.':'لا توجد طرود متبقية للتوصيل.',
  'Pickup map unavailable':'خريطة موقع الاستلام غير متاحة',
  'Vendor contact unavailable':'بيانات اتصال المتجر غير متاحة',
  'Customer contact unavailable':'بيانات اتصال العميل غير متاحة',
  'Request address change':'طلب تغيير العنوان',
  'Request return to vendor':'طلب إرجاع إلى المتجر',
  'Confirm return at vendor':'تأكيد الإرجاع لدى المتجر',
  'Customer Care has authorized a return. Return this package to the vendor location.':'وافقت خدمة العملاء على الإرجاع. يرجى إعادة هذه الشحنة إلى موقع المتجر.',
  'New customer delivery address':'عنوان التسليم الجديد للعميل',
  'Enter the updated address':'أدخل العنوان المحدّث',
  'Pin the new address on the map. Customer Care approval is required before the rider can continue.':'حدد العنوان الجديد على الخريطة. يلزم اعتماد خدمة العملاء قبل أن يتمكن السائق من المتابعة.',
  'Submit address change for review':'إرسال طلب تغيير العنوان للمراجعة',
  'Customer unavailable':'العميل غير متاح',
  'Customer requested return':'العميل طلب الإرجاع',
  'Customer refused delivery':'العميل رفض الاستلام',
  'Unsafe delivery location':'موقع التسليم غير آمن',
  'Choose the reason. Customer unavailability requires a phone call and WhatsApp attempt within the last 30 minutes.':'اختر السبب. يتطلب عدم توفر العميل محاولة اتصال هاتفي ومحاولة عبر واتساب خلال آخر 30 دقيقة.',
  'For customer unavailability, record both a phone call and a WhatsApp contact attempt within the last 30 minutes before requesting a return.':'عند عدم توفر العميل، يجب تسجيل محاولة اتصال هاتفي ومحاولة واتساب خلال آخر 30 دقيقة قبل طلب الإرجاع.',
  'Customer Care authorized this one-time action. The decision has been recorded.':'اعتمدت خدمة العملاء هذا الإجراء لمرة واحدة. تم تسجيل القرار.',

  'This delivery has been resolved. Move to the next customer page.':'تمت معالجة هذا التسليم. انتقل إلى صفحة العميل التالي.',
  'Location and activity monitoring are active.':'تم تفعيل مراقبة الموقع والنشاط.',
  'Open phone settings':'افتح إعدادات الهاتف',
  'Not now':'ليس الآن',
  'You can browse the app without completing setup, but accepting or progressing a delivery requires location and activity monitoring to be enabled.':'يمكنك تصفح التطبيق دون إكمال الإعداد، لكن قبول المهمة أو متابعة التوصيل يتطلب تفعيل مراقبة الموقع والنشاط.',
  ' · Pickup stage':' · مرحلة الاستلام',
  'REPORT AN ISSUE':'الإبلاغ عن مشكلة',
  'REQUEST RETURN TO VENDOR':'طلب إرجاع إلى المتجر',
  'OTHER ACTIONS':'إجراءات أخرى',
  'AVAILABLE BALANCE':'الرصيد المتاح',
  'TASK EARNINGS':'أرباح المهام',
  'Notifications, location and activity permissions must all be enabled before Rider tracking starts.':'يجب تفعيل أذونات الإشعارات والموقع والنشاط قبل بدء تتبع السائق.',
  'Enable notifications before accepting or continuing a delivery.':'فعّل الإشعارات قبل قبول مهمة أو متابعة التوصيل.',
  'Location verification failed':'تعذر التحقق من الموقع',
  'Location verification failed. Distance: ':'تعذر التحقق من الموقع. المسافة: ',
  '; required radius: ':'؛ النطاق المسموح: ',
  '. Request Customer Care authorization.':'. يرجى طلب اعتماد خدمة العملاء.',
  'GPS could not be verified. Request Customer Care authorization before continuing.':'تعذر التحقق من إشارة GPS. يرجى طلب اعتماد خدمة العملاء قبل المتابعة.',
  'The saved stop location is missing. Please request Customer Care assistance.':'موقع نقطة التوقف المحفوظ غير متوفر. يرجى طلب مساعدة خدمة العملاء.',
  'Customer Care has not authorized this return.':'لم تعتمد خدمة العملاء هذا الإرجاع.',
  'A Customer Care location exception is already pending or authorized for this action.':'يوجد بالفعل طلب استثناء للموقع قيد الانتظار أو معتمد لهذا الإجراء.',
  'This task cannot accept a location exception request.':'لا يمكن لهذه المهمة قبول طلب استثناء للموقع.',
  'Pickup exceptions are only available before pickup.':'تتوفر استثناءات الاستلام قبل إتمام الاستلام فقط.',
  'Delivery and return exceptions are only available during an active delivery.':'تتوفر استثناءات التسليم والإرجاع أثناء التوصيل النشط فقط.',
  'This order is not assigned to your active task.':'هذا الطلب غير مرتبط بمهمتك النشطة.',
  'The location problem description must be 500 characters or fewer.':'يجب ألا يتجاوز وصف مشكلة الموقع 500 حرف.',
  'Please describe the location problem.':'يرجى وصف مشكلة الموقع.',
  'Request Customer Care':'طلب مساعدة خدمة العملاء',
  'Try again':'إعادة المحاولة',
  'Location permission is required to confirm pickup or delivery. You can request Customer Care assistance if permission cannot be granted.':'يلزم السماح بالوصول إلى الموقع لتأكيد الاستلام أو التسليم. يمكنك طلب مساعدة خدمة العملاء إذا تعذر منح الإذن.',
  'Turn on device location services, then try again or request Customer Care assistance.':'يرجى تشغيل خدمات الموقع على الجهاز ثم المحاولة مجدداً أو طلب مساعدة خدمة العملاء.',
  'The device reported a simulated GPS location. Please use a genuine location fix or request Customer Care assistance.':'أبلغ الجهاز عن موقع GPS محاكى. يرجى استخدام موقع حقيقي أو طلب مساعدة خدمة العملاء.',
  'GPS accuracy could not be verified. Try again or request Customer Care assistance.':'تعذر التحقق من دقة GPS. يرجى المحاولة مجدداً أو طلب مساعدة خدمة العملاء.',
  'Customer Care request submitted. Reference: ':'تم إرسال طلب خدمة العملاء. المرجع: ',
  'Skipping does not cancel the order.':'تخطي المحطة لا يعني إلغاء الطلب.',
  'Item unavailable':'المنتج غير متوفر',
  'Customer already collected item':'استلم العميل المنتج بالفعل',
  'Vendor unable to prepare order':'المتجر غير قادر على تجهيز الطلب',
  'Vendor operational issue':'مشكلة تشغيلية لدى المتجر',
  'Previous':'السابق',
  'Next':'التالي',
  'Navigate':'التنقل',
  'Customer unreachable':'تعذر الوصول إلى العميل',
  'Unsafe location':'موقع غير آمن',
  'Wrong address':'عنوان غير صحيح',
  'Accident or emergency':'حادث أو حالة طارئة',
  'Order':'الطلب',

  'VENDOR DETAILS':'بيانات المتجر',
  'CUSTOMER DELIVERY':'توصيل العميل',
  'Bulk':'جماعي',
  'Single':'فردي',
  'Awaiting vendor handover':'بانتظار تسليم المتجر',
  'Task under RABTA review':'المهمة قيد مراجعة ربط',
  'This task is paused while RABTA reviews the reported issue.':'تم إيقاف هذه المهمة مؤقتًا أثناء مراجعة ربط للمشكلة المُبلغ عنها.',
  'Pickup stage resolved':'تم إنهاء مرحلة الاستلام',
  'All pickup decisions are recorded. Start the delivery route when you are ready.':'تم تسجيل جميع قرارات الاستلام. ابدأ مسار التوصيل عندما تكون جاهزًا.',
  'Customer names, phone numbers and delivery addresses remain hidden until the entire pickup stage is resolved.':'تظل أسماء العملاء وأرقام هواتفهم وعناوين التوصيل مخفية حتى اكتمال مرحلة الاستلام بالكامل.',
  'Contact number unavailable':'رقم الاتصال غير متاح',
  'Could not start a phone call.':'تعذر بدء المكالمة الهاتفية.',
  'Could not open navigation on this device.':'تعذر فتح تطبيق الملاحة على هذا الجهاز.',
  'Edit profile':'تعديل الملف الشخصي',
  'Save changes':'حفظ التغييرات',
  'Select nationality':'اختر الجنسية',
  'Search nationality':'ابحث عن الجنسية',
  'No matching nationality.':'لا توجد جنسية مطابقة.',
  'Check this image':'راجع هذه الصورة',
  'Make sure the document is sharp and fully visible. Press Done to use it, or Cancel to discard it.':'تأكد من أن المستند واضح ومرئي بالكامل. اضغط تم لاستخدامه أو إلغاء لتجاهله.',
  'Done':'تم',
  'Selected image preview':'معاينة الصورة المحددة',
  'Image ready. Press Save to securely update your compliance documents.':'الصورة جاهزة. اضغط حفظ لتحديث مستندات الامتثال بأمان.',
  'Your saved details. Press Edit profile to change them.':'بياناتك المحفوظة. اضغط تعديل الملف الشخصي لتغييرها.',
  'RABTA asked you to update your details or documents. Open Account to resubmit.':'طلبت ربط تحديث بياناتك أو مستنداتك. افتح الحساب لإعادة الإرسال.',
  'Your account was not approved. Open Account for details or contact Customer Care.':'لم يتم اعتماد حسابك. افتح الحساب للتفاصيل أو تواصل مع خدمة العملاء.',
  'Complete your profile and upload your documents in Account to request approval. You may browse deliveries meanwhile.':'أكمل ملفك الشخصي وارفع مستنداتك من الحساب لطلب الاعتماد. يمكنك تصفح التوصيلات في الأثناء.',
  ' Reason: ':' السبب: ',
  'You are too far from the stop':'أنت بعيد عن نقطة التوقف',
  'GPS is turned off':'خدمة GPS متوقفة',
  'Location permission needed':'إذن الموقع مطلوب',
  'GPS signal too weak':'إشارة GPS ضعيفة',
  'Could not complete this step':'تعذر إكمال هذه الخطوة',
  'Road route unavailable; showing a straight line.':'مسار الطريق غير متاح؛ يظهر خط مباشر.',
 "This delivery has been resolved. Move to the next order.": "تمت معالجة هذا التوصيل. انتقل إلى الطلب التالي.",
 "YOUR EARNINGS": "أرباحك",
 "Notifications are turned off. Turn them on in your phone settings to be alerted about new deliveries.": "الإشعارات متوقفة. فعّلها من إعدادات الهاتف لتصلك تنبيهات التوصيلات الجديدة.",
  'Proof of Pickup':'إثبات الاستلام',
  'Paste customer Google Maps link or address':'الصق رابط خرائط Google للعميل أو اكتب عنوانه',
  'Resolved customer address':'عنوان العميل الذي تم تحديده',
  'Paste the customer Google Maps link or enter the new address.':'الصق رابط خرائط Google للعميل أو أدخل العنوان الجديد.',
  'Google Maps could not resolve this location.':'تعذّر تحديد هذا الموقع عبر خرائط Google.',
  'New customer location found. Verify the pin before submitting it for Customer Care approval.':'تم تحديد موقع العميل الجديد. تحقق من العلامة قبل إرساله إلى خدمة العملاء للموافقة.',
  'Enter the new customer address and pin its exact location on the map.':'أدخل عنوان العميل الجديد وحدد موقعه بدقة على الخريطة.',
  'Return request sent to Customer Care. Reference: ':'تم إرسال طلب الإرجاع إلى خدمة العملاء. رقم المرجع: ',
  'Address change request sent to Customer Care. Distance: ':'تم إرسال طلب تغيير العنوان إلى خدمة العملاء. المسافة: ',
  'Approval level: ':'مستوى الموافقة: ',
  '. Reference: ':'. رقم المرجع: ',
  'Proof of Delivery':'إثبات التسليم',
  'Take pickup photo':'التقاط صورة الاستلام',
  'Take delivery photo':'التقاط صورة التسليم',
  'Photo evidence is required before confirming this stop.':'يلزم التقاط صورة إثبات قبل تأكيد هذه المحطة.',
  'Camera permission is required to capture delivery evidence.':'يلزم السماح باستخدام الكاميرا لالتقاط إثبات التوصيل.',
  'Camera permission is required to submit delivery photo evidence.':'يلزم السماح باستخدام الكاميرا لإرسال صورة إثبات التوصيل.',
  'Photo capture cancelled. The delivery step has not been confirmed.':'تم إلغاء التقاط الصورة. لم يتم تأكيد خطوة التوصيل.',
  'Photo uploaded successfully.':'تم رفع الصورة بنجاح.',
  'Unable to upload photo evidence.':'تعذّر رفع صورة الإثبات.',
};
const ARABIC_COPY_KEYS = Object.keys(ARABIC_COPY).sort((a,b)=>b.length-a.length);
function localizeRiderCopy(value: string, language: 'en' | 'ar') {
  if (language !== 'ar') return value;
  if (ARABIC_COPY[value]) return ARABIC_COPY[value];
  return ARABIC_COPY_KEYS.reduce((result,key)=>result.includes(key) ? result.split(key).join(ARABIC_COPY[key]) : result, value);
}
function Text(props: React.ComponentProps<typeof NativeText>) {
  const { language, isRTL } = useRabtaPreferences();
  const children = React.Children.map(props.children, child =>
    typeof child === 'string' ? localizeRiderCopy(child, language) : child
  );
  return <NativeText {...props} style={[{ writingDirection: isRTL ? 'rtl' : 'ltr', textAlign: isRTL ? 'right' : 'left' }, props.style]}>{children}</NativeText>;
}
function TextInput(props: React.ComponentProps<typeof NativeTextInput>) {
  const { language, isRTL } = useRabtaPreferences();
  const ltrField = props.keyboardType === 'email-address' || props.keyboardType === 'phone-pad' ||
    props.keyboardType === 'number-pad' || props.keyboardType === 'decimal-pad' ||
    props.secureTextEntry || props.autoCapitalize === 'none' || props.autoCapitalize === 'characters';
  return <NativeTextInput {...props}
    placeholder={typeof props.placeholder === 'string' ? localizeRiderCopy(props.placeholder, language) : props.placeholder}
    style={[{ writingDirection: ltrField ? 'ltr' : isRTL ? 'rtl' : 'ltr', textAlign: ltrField ? 'left' : isRTL ? 'right' : 'left' }, props.style]}
  />;
}

function errorMessage(error: unknown) {
  if (typeof error === 'string') return error;
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object') {
    const value = error as Record<string, unknown>;
    const message = typeof value.message === 'string' ? value.message.trim() : '';
    const details = typeof value.details === 'string' ? value.details.trim() : '';
    const hint = typeof value.hint === 'string' ? value.hint.trim() : '';
    const parts = [message, details, hint].filter(Boolean);
    if (parts.length) return [...new Set(parts)].join(' ');
    try {
      const serialized = JSON.stringify(error);
      if (serialized && serialized !== '{}') return serialized;
    } catch { /* use the safe fallback below */ }
  }
  return 'An unexpected error occurred. Please try again or contact RABTA support.';
}

/** Identifiers (references, phone numbers, coordinates, IBAN) always read left-to-right, aligned to the reading edge. */
function Ltr({ children, style, ...rest }: React.ComponentProps<typeof NativeText>) {
  const { isRTL, language } = useRabtaPreferences();
  const localized = React.Children.map(children, child => typeof child === 'string' ? localizeRiderCopy(child, language) : child);
  return <NativeText {...rest} style={[{ writingDirection: 'ltr', textAlign: isRTL ? 'right' : 'left' }, style]}>{'\u2066'}{localized}{'\u2069'}</NativeText>;
}

type CapturedFix = { p_lat: number; p_lng: number; p_accuracy_m: number; p_captured_at: string };
class LocationFailure extends Error {
  kind: LocationFailureKind;
  fix: CapturedFix | null;
  constructor(kind: LocationFailureKind, message: string, fix: CapturedFix | null = null) {
    super(message);
    this.kind = kind;
    this.fix = fix;
  }
}

function Button({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { isDark, isRTL } = useRabtaPreferences();
  const styles = createRiderStyles(isDark, isRTL);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.button, pressed && !disabled && styles.buttonPressed, disabled && styles.disabled]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export default function RiderDashboard({ canAcceptTasks, onSignOut }: Props) {
  const { language, isRTL, t, isDark } = useRabtaPreferences();
  const styles = createRiderStyles(isDark, isRTL);
  const [tab, setTab] = useState<Tab>('available');
  const previousTabRef = useRef<Tab>('available');
  const refreshGenerationRef = useRef(0);
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const [pendingDocuments, setPendingDocuments] = useState<Partial<Record<'civil_id_front_path' | 'civil_id_back_path' | 'profile_photo_path', { base64: string; mimeType: string }>>>({});
  const [vendorDetails, setVendorDetails] = useState<Record<string, any>>({});
  const [customerContacts, setCustomerContacts] = useState<Record<string, { name: string; mobile: string }>>({});
  const [activeStopIndex, setActiveStopIndex] = useState(0);
  const [openSkipMenuFor, setOpenSkipMenuFor] = useState<string | null>(null);
  const [trackingReady, setTrackingReady] = useState(false);
  const [trackingSetupVisible, setTrackingSetupVisible] = useState(false);
  const [trackingSetupStep, setTrackingSetupStep] = useState<'notifications' | 'location'>('notifications');
  const [trackingSetupError, setTrackingSetupError] = useState('');
  const motionSubscriptionRef = useRef<Location.LocationSubscription | null>(null);
  const [deliveryChangeStates, setDeliveryChangeStates] = useState<Record<string, any>>({});
  const [addressChangeOpenFor, setAddressChangeOpenFor] = useState<string | null>(null);
  const [addressChangeAddress, setAddressChangeAddress] = useState('');
  const [addressChangeLink, setAddressChangeLink] = useState('');
  const [addressChangeResolving, setAddressChangeResolving] = useState(false);
  const [addressChangeLat, setAddressChangeLat] = useState<number | null>(null);
  const [addressChangeLng, setAddressChangeLng] = useState<number | null>(null);
  const [available, setAvailable] = useState<AvailableTask[]>([]);
  const [availabilityStatus, setAvailabilityStatus] = useState<'online' | 'offline'>('offline');
  const [shiftActive, setShiftActive] = useState(false);
  const [availabilityPending, setAvailabilityPending] = useState<AvailabilityPending>(null);
  const availabilityBusy = availabilityPending !== null;
  const [syncing, setSyncing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const pendingUploadRef = useRef(createPendingUploadMemory());
  const [suspendedUntil, setSuspendedUntil] = useState<string | null>(null);
  // Effective availability: the server only dispatches to riders who are online AND on shift, and this screen only ever writes both together.
  const isOnline = availabilityStatus === 'online' && shiftActive;
  const [active, setActive] = useState<ActiveTask | null>(null);
  const [activeDetailsTaskId, setActiveDetailsTaskId] = useState<string | null>(null);
  const activeDetailsTaskIdRef = useRef<string | null>(null);
  const [stops, setStops] = useState<TaskStop[]>([]);
  const [history, setHistory] = useState<HistoryTask[]>([]);
  const [earningRows, setEarningRows] = useState<Record<string, any>[]>([]);
  const [earningsOverview, setEarningsOverview] = useState<Record<string, any>>({});
  const [historyRefs, setHistoryRefs] = useState<Record<string, { label?: string | null; orders?: { vendor_order_number?: string | null; rbt?: string | null }[] }>>({});
  const [busy, setBusy] = useState(false);
  const [pickupStage, setPickupStage] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [profile, setProfile] = useState<Record<string, any>>({});
  const [payout, setPayout] = useState<Record<string, any>>({});
  const [payoutOverview, setPayoutOverview] = useState<Record<string, any>>({});
  const [payoutHistory, setPayoutHistory] = useState<Record<string, any>[]>([]);
  const [notifications, setNotifications] = useState<Record<string, any>[]>([]);
  const [withdrawalAmount, setWithdrawalAmount] = useState('');
  const [accountBusy, setAccountBusy] = useState(false);
  const [supportSettings, setSupportSettings] = useState<Record<string,string>>({});
  const [editingProfile, setEditingProfile] = useState(false);
  const [pushWarning, setPushWarning] = useState('');
  const [profileDraft, setProfileDraft] = useState<Record<string, any>>({});
  const [previewDoc, setPreviewDoc] = useState<{ kind: 'civil_id_front_path' | 'civil_id_back_path' | 'profile_photo_path'; base64: string; mimeType: string } | null>(null);
  const [nationalityOpen, setNationalityOpen] = useState(false);
  const [nationalityQuery, setNationalityQuery] = useState('');
  const [helpArticles, setHelpArticles] = useState<Record<string, any>[]>([]);
  const [expandedHelpArticle, setExpandedHelpArticle] = useState<string | null>(null);
  // The server profile is the source of truth once loaded, so an Admin decision (approve, revoke, request update) takes effect
  // without re-login. Before the profile has loaded, fall back to the status the app was opened with.
  const riderApproved = profile.verification_status ? profile.verification_status === 'approved' : canAcceptTasks;
  const reviewNote = String(profile.verification_review_note ?? '').trim();
  const approvalNotice = profile.verification_status === 'rejected' && profile.verification_review_action === 'resubmission_requested'
      ? 'RABTA asked you to update your details or documents. Open Account to resubmit.' + (reviewNote ? ' Reason: ' + reviewNote : '')
    : profile.verification_status === 'rejected'
      ? 'Your account was not approved. Open Account for details or contact Customer Care.' + (reviewNote ? ' Reason: ' + reviewNote : '')
    : profile.verification_status === 'unsubmitted'
      ? 'Complete your profile and upload your documents in Account to request approval. You may browse deliveries meanwhile.'
    : 'Your account is awaiting approval. You may browse available deliveries, but cannot accept tasks yet.';
  const unreadCount = notifications.filter(n => !n.read_at).length;
  const complianceKinds = ['civil_id_front_path','civil_id_back_path','profile_photo_path'] as const;
  const hasAllComplianceImages = complianceKinds.every(kind => Boolean(pendingDocuments[kind] || profile[kind]));
  const hasPendingComplianceChanges = complianceKinds.some(kind => Boolean(pendingDocuments[kind]));
  const needsInitialVerificationSubmission = !profile.civil_id_submitted_at && profile.verification_status !== 'approved' && Boolean(String(profile.civil_id_number ?? '').trim());
  const canSaveCompliance = hasAllComplianceImages && (hasPendingComplianceChanges || needsInitialVerificationSubmission);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (tab === 'alerts') scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [tab]);

  useEffect(() => {
    if (tab !== 'help') return;
    let alive = true;
    void Promise.all([
      supabase.rpc('rider_list_help_articles'),
      supabase.from('platform_settings').select('setting_key,setting_value').in('setting_key',[
        'support_whatsapp','support_email','support_message_en','support_message_ar','support_hours_en','support_hours_ar'
      ]),
    ]).then(([helpResult,supportResult]) => {
      if (!alive) return;
      if (helpResult.error) setError(helpResult.error.message);
      else setHelpArticles((helpResult.data ?? []) as Record<string, any>[]);
      if (supportResult.error) setError(supportResult.error.message);
      else setSupportSettings(Object.fromEntries((supportResult.data ?? []).map((item:any)=>[
        item.setting_key,String(item.setting_value ?? '')
      ])));
    });
    return () => { alive = false; };
  }, [tab]);

  // ---- Refresh architecture -------------------------------------------------------------------------------------
  // Critical data (offers, active task + stops, availability) is fetched first and clears the loading/refresh spinners.
  // Secondary data (history, profile, earnings, support/help) loads afterwards and never blocks the spinner or the queue.
  // Only one critical cycle runs at a time; a request made while one is in flight queues exactly one trailing cycle that
  // starts after the request, so an action's follow-up refresh can never be satisfied by a response that began before it.
  const availabilitySeqRef = useRef(0);
  const acceptLockRef = useRef(false);
  const stopActionLockRef = useRef(false);
  // Evidence already stored for this stop/stage during the current confirmation attempt (key: task:order:stage). Lets a retry after
  // a location failure reuse the photo instead of forcing a second capture/upload; cleared once the stop action succeeds.
  const evidenceStoredRef = useRef(createEvidenceMemory());
  const refreshErrorShownRef = useRef(false);
  const aliveRef = useRef(true);
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);

  const loadSecondary = useCallback(async (refreshId: number, userId: string) => {
    try {
      const [historyResult, supportResult, helpResult, profileResult, earnResult, earningsOverviewResult, refResult] = await Promise.all([
        supabase.from('rider_tasks').select('*').eq('rider_user_id', userId).in('status', ['delivered', 'returned', 'cancelled']).order('accepted_at', { ascending: false }),
        supabase.from('platform_settings').select('setting_key,setting_value').in('setting_key', ['support_whatsapp', 'support_email', 'support_message_en', 'support_message_ar', 'support_hours_en', 'support_hours_ar']),
        supabase.rpc('rider_list_help_articles'),
        supabase.from('rider_profiles').select('*').eq('user_id', userId).maybeSingle(),
        supabase.rpc('rider_my_earnings', { p_limit: 1000 }),
        supabase.rpc('rider_earnings_overview'),
        supabase.rpc('rider_task_history', { p_limit: 200 }),
      ]);
      if (!aliveRef.current || refreshId !== refreshGenerationRef.current) return;
      if (!historyResult.error) setHistory((historyResult.data ?? []) as HistoryTask[]);
      if (!supportResult.error) setSupportSettings(Object.fromEntries((supportResult.data ?? []).map((item: any) => [item.setting_key, String(item.setting_value ?? '')])));
      if (!helpResult.error) setHelpArticles((helpResult.data ?? []) as Record<string, any>[]);
      if (!profileResult.error) setProfile((profileResult.data ?? {}) as Record<string, any>);
      if (!earnResult.error) setEarningRows((earnResult.data ?? []) as Record<string, any>[]);
      if (!earningsOverviewResult.error) setEarningsOverview((earningsOverviewResult.data ?? {}) as Record<string, any>);
      if (!refResult.error) {
        setHistoryRefs(Object.fromEntries(((refResult.data ?? []) as any[]).map(row => [String(row.task_id), { label: row.label, orders: row.orders }])));
      }
    } catch {
      // Secondary data is optional; a failure here must never surface as a task-queue error.
    }
  }, []);

  const runRefresh = useCallback(async (): Promise<void> => {
    if (!aliveRef.current) return;
    const refreshId = ++refreshGenerationRef.current;
    const availabilitySeqAtStart = availabilitySeqRef.current;
    const refreshStartedAt = Date.now();
    setSyncing(true);
    try {
      // getSession reads the locally stored session (no network round-trip); every query below is still RLS/RPC-authorised server-side.
      const { data: sessionData, error: authError } = await supabase.auth.getSession();
      const userId = sessionData.session?.user.id;
      if (authError || !userId) throw authError ?? new Error('Please sign in again.');

      const [offersResult, activeResult, availabilityResult] = await Promise.all([
        supabase.rpc('rider_available_tasks'),
        supabase
          .from('rider_tasks')
          .select('*')
          .eq('rider_user_id', userId)
          .in('status', ['accepted', 'picked_up', 'in_progress', 'review_required'])
          .order('accepted_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase.from('rider_availability').select('availability_status,shift_active').maybeSingle(),
      ]);
      if (!aliveRef.current || refreshId !== refreshGenerationRef.current) return;

      // Offers and the active task are replaced together or not at all: an error keeps the last good state instead of blanking it.
      if (offersResult.error) throw offersResult.error;
      if (activeResult.error) throw activeResult.error;

      const activeTask = activeResult.data as ActiveTask | null;
      const offerRows = (offersResult.data ?? []) as AvailableTask[];
      // The server answers [] for offline AND suspended riders. Only when the list is empty, look up an active suspension (own rows, RLS)
      // so the empty state can explain itself. A failed lookup never blocks the critical data.
      if (offerRows.length === 0) {
        const { data: suspensionRows } = await supabase.from('rider_suspensions').select('ends_at').eq('rider_user_id', userId).eq('status', 'active').gt('ends_at', new Date().toISOString()).order('ends_at', { ascending: false }).limit(1);
        if (!aliveRef.current || refreshId !== refreshGenerationRef.current) return;
        setSuspendedUntil(suspensionRows?.[0]?.ends_at ?? null);
      } else {
        setSuspendedUntil(null);
      }
      setAvailable(offerRows);
      setActive(activeTask);
      if (!activeTask) {
        activeDetailsTaskIdRef.current = null;
        setActiveDetailsTaskId(null);
      } else if (activeDetailsTaskIdRef.current !== activeTask.id) {
        activeDetailsTaskIdRef.current = null;
        setActiveDetailsTaskId(null);
      }
      // Jobs needs only offers + the active-task resume summary. Release its blocking loader now;
      // Current has its own non-blocking details placeholder until task-specific queries finish.
      setLoading(false);
      // Availability: apply only confirmed server data, and never overwrite a toggle the rider made after this cycle began.
      if (!availabilityResult.error && availabilitySeqRef.current === availabilitySeqAtStart && !availabilityToggleRef.current?.busy) {
        const row = availabilityResult.data as { availability_status?: string; shift_active?: boolean } | null;
        const online = row?.availability_status === 'online' && Boolean(row?.shift_active);
        setAvailabilityStatus(online ? 'online' : 'offline');
        setShiftActive(online);
        availabilityToggleRef.current?.sync(online);
      }

      if (activeTask) {
        const [{ data: detailData, error: detailError }, { data: vendorData, error: vendorError }] = await Promise.all([
          supabase.rpc('rider_task_details', { p_task_id: activeTask.id }),
          supabase.rpc('rider_task_vendor', { p_task_id: activeTask.id }),
        ]);
        if (!aliveRef.current || refreshId !== refreshGenerationRef.current) return;
        if (detailError) throw detailError;
        if (vendorError) throw vendorError;

        const nextStops = (detailData ?? []) as TaskStop[];
        setStops(nextStops);
        setVendorDetails((vendorData ?? {}) as Record<string, any>);
        const changeRows = await Promise.all(nextStops.map(async stop => {
          const { data, error: changeError } = await supabase.rpc('rider_delivery_change_status', { p_task_id: activeTask.id, p_order_id: stop.order_id });
          return changeError || !data ? null : [stop.order_id, data] as const;
        }));
        if (!aliveRef.current || refreshId !== refreshGenerationRef.current) return;

        const nextChangeStates: Record<string, any> = {};
        for (const row of changeRows) if (row) nextChangeStates[row[0]] = row[1];
        setDeliveryChangeStates(nextChangeStates);
        const pickupResolved = nextStops.length > 0 && nextStops.every(stop =>
          ['picked_up', 'delivered', 'failed', 'returned', 'skipped'].includes(stop.stop_status)
        );
        if (pickupResolved && ['picked_up', 'in_progress', 'review_required'].includes(activeTask.status)) {
          const contactRows = await Promise.all(nextStops
            .filter(stop => ['picked_up', 'delivered', 'failed', 'returned'].includes(stop.stop_status))
            .map(async stop => {
              const { data, error: contactError } = await supabase.rpc('rider_order_contact', { p_order_id: stop.order_id });
              return contactError || !data ? null : [stop.order_id, data as { name: string; mobile: string }] as const;
            }));
          if (!aliveRef.current || refreshId !== refreshGenerationRef.current) return;
          const nextContacts: Record<string, { name: string; mobile: string }> = {};
          for (const row of contactRows) if (row) nextContacts[row[0]] = row[1];
          setCustomerContacts(nextContacts);
        } else {
          setCustomerContacts({});
        }
        activeDetailsTaskIdRef.current = activeTask.id;
        setActiveDetailsTaskId(activeTask.id);
      } else {
        activeDetailsTaskIdRef.current = null;
        setActiveDetailsTaskId(null);
        setStops([]);
        setVendorDetails({});
        setCustomerContacts({});
        setDeliveryChangeStates({});
        setAddressChangeOpenFor(null);
        setActiveStopIndex(0);
      }
      // Core task data is already visible; secondary account data continues in the background.
      const criticalMs = Date.now() - refreshStartedAt;
      setRefreshFailed(false);
      console.log('[rider-diagnostics] refresh critical ' + criticalMs + ' ms');
      // A refresh failure banner clears itself once a later refresh succeeds; action errors are never cleared by background cycles.
      if (refreshErrorShownRef.current) { refreshErrorShownRef.current = false; setError(''); }
      void loadSecondary(refreshId, userId);
    } catch (e) {
      if (aliveRef.current && refreshId === refreshGenerationRef.current) { refreshErrorShownRef.current = true; setRefreshFailed(true); setError(errorMessage(e)); }
    } finally {
      if (aliveRef.current && refreshId === refreshGenerationRef.current) { setLoading(false); setSyncing(false); }
    }
  }, [loadSecondary]);

  const refresh = useMemo(() => createSingleFlight(runRefresh, 20000, () => {
    // The scheduler gives up waiting after 20 seconds. Invalidate the underlying request too:
    // Supabase may still resolve later on a slow network, but that stale response must not overwrite newer UI state.
    if (!aliveRef.current) return;
    refreshGenerationRef.current += 1;
    refreshErrorShownRef.current = true;
    setRefreshFailed(true);
    setSyncing(false);
    setError('RABTA is taking longer than expected to refresh. Your last confirmed delivery state is kept; try again when your connection is stable.');
  }), [runRefresh]);

  // Pull-to-refresh: the spinner covers the critical cycle only.
  const refreshManually = useCallback(async () => {
    setRefreshing(true);
    try { await refresh(); } finally { if (aliveRef.current) setRefreshing(false); }
  }, [refresh]);

  // Event-driven refreshes (realtime bursts, push received) are debounced into a single cycle and never touch the spinner.
  const debouncer = useMemo(() => createDebouncer(() => { void refresh(); }, 800), [refresh]);
  const scheduleRefresh = debouncer.call;
  useEffect(() => () => debouncer.cancel(), [debouncer]);

  // One authoritative Online/Offline toggle (see lib/riderAvailability). The confirmed state only ever changes to what the server returns.
  // `shift_active` stays a compatibility field that always equals the availability status written here.
  const availabilityToggleRef = useRef<ReturnType<typeof createAvailabilityToggle> | null>(null);
  if (!availabilityToggleRef.current) {
    availabilityToggleRef.current = createAvailabilityToggle(false, {
      save: async goOnline => {
        const { data, error: saveError } = await supabase.rpc('rider_set_availability', {
          p_availability_status: goOnline ? 'online' : 'offline',
          p_shift_active: goOnline,
        });
        if (saveError) throw saveError;
        const row = (Array.isArray(data) ? data[0] : data) as { availability_status?: string; shift_active?: boolean } | null;
        return row ? row.availability_status === 'online' && Boolean(row.shift_active) : goOnline;
      },
      // Device prerequisites only. Rider approval, suspension and shift rules are enforced by the server RPC and are not duplicated here.
      precheck: async () => {
        if (!(await Location.hasServicesEnabledAsync())) return 'gps_off';
        if (!(await ensureRiderTrackingReady())) return 'permissions';
        return null;
      },
      onPending: pending => {
        if (!aliveRef.current) return;
        if (pending) availabilitySeqRef.current += 1;
        setAvailabilityPending(pending);
      },
      onConfirmed: online => {
        if (!aliveRef.current) return;
        setAvailabilityStatus(online ? 'online' : 'offline');
        setShiftActive(online);
        availabilitySeqRef.current += 1;
      },
      onTiming: info => console.log('[rider-diagnostics] availability ' + (info.goOnline ? 'online' : 'offline') + (info.ok ? ' ok ' : ' failed ') + info.ms + ' ms'),
    });
  }
  const toggleAvailability = useCallback(async () => {
    const toggle = availabilityToggleRef.current;
    if (!toggle || toggle.busy) return;
    setError('');
    setNotice('');
    const result = await toggle.toggle();
    if (!aliveRef.current || (!result.ok && result.reason === 'busy')) return;
    if (result.ok) {
      void refresh(); // offer visibility depends on availability; the confirmation does not wait for it
    } else if (result.reason === 'precheck_failed') {
      setError(result.message === 'gps_off'
        ? 'Turn on your phone location (GPS) to go online.'
        : 'Allow location and notifications to go online.');
    } else {
      setError((result.message || 'Could not update your availability.') + ' Your status is unchanged. Tap to try again.');
    }
  }, [refresh]);

  useEffect(() => {
    void refresh();
    // Audible alerts are delivered by server push (see rider-push-dispatch). This subscription only keeps the lists fresh;
    // it deliberately does not raise local notifications, which fired for unpaid orders and duplicated the push.
    void ensureAndroidChannel().catch(() => undefined);
    const channel = supabase.channel('rider-available-orders-native')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_orders' }, () => { scheduleRefresh(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rider_tasks' }, () => { scheduleRefresh(); })
      .subscribe();
    // Foreground and periodic refreshes are owned by the single sync effect further down (no duplicate timers).
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [refresh, scheduleRefresh]);

  // Push: show/sound while open, register the device token, and open Jobs when a notification is tapped.
  const pushHandledRef = useRef(createHandledTracker());
  const activeRef = useRef(false);
  const pushRegisteredAtRef = useRef(0);
  useEffect(() => { activeRef.current = !!active; }, [active]);
  useEffect(() => { configureNotificationHandler(); }, []);
  const registerPush = useCallback(async (force = false, devicePushToken?: DevicePushToken) => {
    const now = Date.now();
    if (!force && now - pushRegisteredAtRef.current < 6 * 3600 * 1000) return;
    pushRegisteredAtRef.current = now;
    const result = await registerRiderPush(devicePushToken);
    if (!result.ok) {
      pushRegisteredAtRef.current = 0;
      setPushWarning(result.reason === 'permission'
        ? 'Notifications are turned off. Turn them on in your phone settings to be alerted about new deliveries.'
        : 'RABTA could not register this phone for delivery alerts. Please sign in again or contact RABTA Support.');
    } else setPushWarning('');
    return result;
  }, []);
  useEffect(() => {
    void Notifications.getPermissionsAsync().then(permission => {
      if (permission.granted || permission.status === 'granted') void registerPush();
    }).catch(() => undefined);
  }, [registerPush]);

  useEffect(() => {
    let alive = true;
    const syncTracking = async () => {
      try {
        const permissions = await getRiderTrackingPermissions();
        if (!alive) return;
        const locationAndActivityReady = permissions.foregroundLocation && permissions.backgroundLocation && permissions.motionActivity && permissions.locationServices;
        setTrackingReady(permissions.ready);
        if (!permissions.notifications) setTrackingSetupStep('notifications');
        else if (!locationAndActivityReady) setTrackingSetupStep('location');
        setTrackingSetupVisible(!permissions.ready);
        if (permissions.ready) {
          await startRiderBackgroundLocation(permissions);
          motionSubscriptionRef.current?.remove();
          const subscription = await watchRiderMotionActivity();
          if (alive) motionSubscriptionRef.current = subscription;
          else subscription.remove();
        } else {
          motionSubscriptionRef.current?.remove();
          motionSubscriptionRef.current = null;
          await stopRiderBackgroundLocation();
        }
        if (permissions.notifications) void registerPush();
      } catch (trackingError) {
        if (alive) {
          setTrackingReady(false);
          setTrackingSetupStep('location');
          setTrackingSetupVisible(true);
          setTrackingSetupError(trackingError instanceof Error ? trackingError.message : 'Rider tracking is not ready.');
        }
      }
    };
    void syncTracking();
    const appStateSubscription = AppState.addEventListener('change', state => {
      if (state === 'active') void syncTracking();
    });
    return () => {
      alive = false;
      appStateSubscription.remove();
      motionSubscriptionRef.current?.remove();
      motionSubscriptionRef.current = null;
    };
  }, [registerPush]);

  const enableRiderNotifications = useCallback(async () => {
    setTrackingSetupError('');
    try {
      const result = await registerPush(true);
      if (!result?.ok) {
        setTrackingSetupError(result?.message ?? 'Notifications could not be enabled. Check phone settings.');
        return;
      }
      const permissions = await getRiderTrackingPermissions();
      setTrackingReady(permissions.ready);
      if (!permissions.ready) setTrackingSetupStep(!permissions.notifications ? 'notifications' : 'location');
      setTrackingSetupVisible(!permissions.ready);
      if (permissions.ready) {
        await startRiderBackgroundLocation(permissions);
        motionSubscriptionRef.current?.remove();
        motionSubscriptionRef.current = await watchRiderMotionActivity();
      }
    } catch (trackingError) {
      setTrackingReady(false);
      setTrackingSetupStep('location');
      setTrackingSetupVisible(true);
      setTrackingSetupError(trackingError instanceof Error ? trackingError.message : 'Rider tracking is not ready.');
    }
  }, [registerPush]);

  const enableRiderLocationAndActivity = useCallback(async () => {
    setTrackingSetupError('');
    try {
      const result = await requestRiderLocationAndActivity();
      if (!result.ok) {
        setTrackingSetupError(result.reason ?? 'Location and activity permissions are required.');
        return;
      }
      const permissions = await getRiderTrackingPermissions();
      setTrackingReady(permissions.ready);
      if (!permissions.ready) {
        setTrackingSetupStep(!permissions.notifications ? 'notifications' : 'location');
        setTrackingSetupVisible(true);
        setTrackingSetupError(!permissions.notifications
          ? 'Enable notifications before accepting or continuing a delivery.'
          : 'Location and Google Activity Recognition must remain enabled to accept or continue a delivery.');
        return;
      }
      await startRiderBackgroundLocation(permissions);
      setTrackingSetupVisible(false);
      motionSubscriptionRef.current?.remove();
      motionSubscriptionRef.current = await watchRiderMotionActivity();
    } catch (trackingError) {
      setTrackingReady(false);
      setTrackingSetupStep('location');
      setTrackingSetupVisible(true);
      setTrackingSetupError(trackingError instanceof Error ? trackingError.message : 'Background tracking could not start.');
    }
  }, []);

  async function ensureRiderTrackingReady(): Promise<boolean> {
    const permissions = await getRiderTrackingPermissions();
    const ready = permissions.ready;
    setTrackingReady(ready);
    if (!ready) {
      setTrackingSetupStep(!permissions.notifications ? 'notifications' : 'location');
      setTrackingSetupVisible(true);
      setTrackingSetupError(!permissions.notifications
        ? 'Enable notifications before accepting or continuing a delivery.'
        : 'Location and Google Activity Recognition must remain enabled to accept or continue a delivery.');
      return false;
    }
    try {
      await startRiderBackgroundLocation(permissions);
      return true;
    } catch (trackingError) {
      setTrackingSetupStep('location');
      setTrackingSetupVisible(true);
      setTrackingSetupError(trackingError instanceof Error ? trackingError.message : 'Background tracking could not start.');
      return false;
    }
  }
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void registerPush(); });
    const tokenSub = Notifications.addPushTokenListener(devicePushToken => { void registerPush(true, devicePushToken); });
    const received = Notifications.addNotificationReceivedListener(() => { scheduleRefresh(); });
    return () => { sub.remove(); tokenSub.remove(); received.remove(); };
  }, [registerPush, scheduleRefresh]);
  const lastResponse = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!lastResponse || lastResponse.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    if (!pushHandledRef.current.firstTime(lastResponse.notification.request.identifier)) return;
    const route = routeForPush(parsePushData(lastResponse.notification.request.content.data), activeRef.current);
    if (route.tab) setTab(route.tab);
    if (route.refresh) void refresh();
  }, [lastResponse, refresh]);

  const loadAccount = useCallback(async () => {
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) throw authError ?? new Error('Please sign in again.');
    const [p, destination, overview, history, alerts, support] = await Promise.all([
      supabase.from('rider_profiles').select('*').eq('user_id', auth.user.id).maybeSingle(),
      supabase.rpc('rider_get_payout_destination'),
      supabase.rpc('rider_payout_overview'),
      supabase.rpc('rider_payout_history'),
      supabase.rpc('my_notifications', { p_limit: 50 }),
      supabase.from('platform_settings').select('setting_key,setting_value').in('setting_key',['support_whatsapp','support_email','support_message_en','support_message_ar','support_hours_en','support_hours_ar']),
    ]);
    if (p.error) throw p.error;
    if (destination.error) throw destination.error;
    if (overview.error) throw overview.error;
    if (history.error) throw history.error;
    if (alerts.error) throw alerts.error;
    if (support.error) throw support.error;
    setProfile((p.data ?? {}) as Record<string, any>);
    const dest = Array.isArray(destination.data) ? destination.data[0] : destination.data;
    setPayout((dest ?? {}) as Record<string, any>);
    const ov = Array.isArray(overview.data) ? overview.data[0] : overview.data;
    setPayoutOverview((ov ?? {}) as Record<string, any>);
    setPayoutHistory((history.data ?? []) as Record<string, any>[]);
    setNotifications((alerts.data ?? []) as Record<string, any>[]);
    setSupportSettings(Object.fromEntries((support.data ?? []).map((item:any)=>[item.setting_key,String(item.setting_value ?? '')])));
  }, []);

  useEffect(() => {
    void loadAccount().catch(e => setError(errorMessage(e)));
  }, [loadAccount]);

  // Foreground + periodic sync (the only timer/app-state refresh for the Jobs data). Realtime can be suspended in the background or
  // drop silently on mobile networks, so: refresh on return to the foreground and every 30 s while visible. Overlapping requests
  // collapse into one cycle (see refresh()); the heavier Account data (payout, notifications) reloads at most once a minute.
  const lastSyncRef = useRef(0);
  const lastAccountSyncRef = useRef(0);
  useEffect(() => {
    const sync = () => {
      const now = Date.now();
      if (now - lastSyncRef.current < 5000) return;
      lastSyncRef.current = now;
      void refresh();
      if (now - lastAccountSyncRef.current >= 60000) {
        lastAccountSyncRef.current = now;
        void loadAccount().catch(() => undefined);
      }
    };
    const sub = AppState.addEventListener('change', state => { if (state === 'active') sync(); });
    const timer = setInterval(() => { if (AppState.currentState === 'active') sync(); }, 30000);
    return () => { sub.remove(); clearInterval(timer); };
  }, [loadAccount, refresh]);

  // A new Admin decision arrives as a notification; reload the profile immediately when the list gains an unread item.
  const knownUnreadRef = useRef(0);
  useEffect(() => {
    if (unreadCount > knownUnreadRef.current) {
      scheduleRefresh();
      void loadAccount().catch(() => undefined);
    }
    knownUnreadRef.current = unreadCount;
  }, [unreadCount, scheduleRefresh, loadAccount]);

  async function uploadRiderImage(kind: 'civil_id_front_path' | 'civil_id_back_path' | 'profile_photo_path', camera: boolean) {
    setAccountBusy(true); setError('');
    try {
      if (camera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) throw new Error('Camera permission is required to take this photo.');
      } else {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) throw new Error('Photo library permission is required.');
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, quality: 0.82, base64: true };
      const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      if (!asset.base64) throw new Error('The selected image could not be read. Please try again.');
      // Show a preview first; the image only becomes a pending change when the rider presses Done.
      setPreviewDoc({ kind, base64: asset.base64!, mimeType: asset.mimeType ?? 'image/jpeg' });
    } catch (e) { setError(errorMessage(e)); }
    finally { setAccountBusy(false); }
  }

  function chooseRiderImage(kind: 'civil_id_front_path' | 'civil_id_back_path' | 'profile_photo_path') {
    const label = kind === 'civil_id_front_path' ? 'Civil ID front' : kind === 'civil_id_back_path' ? 'Civil ID back' : 'Profile photo';
    showRiderAlert('Add ' + label, 'Take a new photo or choose an existing image.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Take photo', onPress: () => void uploadRiderImage(kind, true) },
      { text: 'Choose image', onPress: () => void uploadRiderImage(kind, false) },
    ]);
  }

  function startProfileEdit() {
    setProfileDraft({});
    setEditingProfile(true);
    setError(''); setNotice('');
  }

  function cancelProfileEdit() {
    setProfileDraft({});
    setEditingProfile(false);
  }

  async function saveProfileDetails() {
    const changes = changedProfileFields(profile, { ...profile, ...profileDraft });
    if (!Object.keys(changes).length) { setEditingProfile(false); return; }
    setAccountBusy(true); setError(''); setNotice('');
    try {
      const {data:auth,error:authError}=await supabase.auth.getUser();
      if(authError||!auth.user)throw authError??new Error('Please sign in again.');
      const {error}=await supabase.from('rider_profiles').update(changes).eq('user_id',auth.user.id);
      if(error)throw error;
      setNotice('Personal and vehicle details saved.');
      setEditingProfile(false);
      setProfileDraft({});
      await loadAccount();
    } catch(e){setError(errorMessage(e));}
    finally{setAccountBusy(false);}
  }

  async function saveComplianceDocuments() {
    setAccountBusy(true); setError(''); setNotice('');
    try {
      const {data:auth,error:authError}=await supabase.auth.getUser();
      if(authError||!auth.user)throw authError??new Error('Please sign in again.');
      const kinds = ['civil_id_front_path','civil_id_back_path','profile_photo_path'] as const;
      const updatedPaths: Partial<Record<typeof kinds[number], string>> = {};
      for (const kind of kinds) {
        const pending = pendingDocuments[kind];
        if (!pending) continue;
        const bytes = Uint8Array.from(atob(pending.base64), ch => ch.charCodeAt(0));
        const extension = pending.mimeType.includes('png') ? 'png' : 'jpg';
        // Reuse the existing object path when replacing a document. New documents
        // receive a stable per-user path, so retries overwrite instead of duplicating.
        const path = String(profile[kind] ?? '') || auth.user.id + '/' + kind.replace('_path','') + '.' + extension;
        const { error: uploadError } = await supabase.storage.from('rider-private-documents').upload(
          path, bytes, { contentType: pending.mimeType, upsert: true }
        );
        if (uploadError) throw uploadError;
        updatedPaths[kind] = path;
      }
      const profileUpdate: Record<string,string> = { ...updatedPaths };
      const civilIdNumber = String(profile.civil_id_number ?? '').trim();
      if (civilIdNumber) profileUpdate.civil_id_number = civilIdNumber;
      if (Object.keys(profileUpdate).length) {
        const { error: updateError } = await supabase.from('rider_profiles').update(profileUpdate).eq('user_id',auth.user.id);
        if (updateError) throw updateError;
      }
      const finalPaths = { ...profile, ...updatedPaths };
      const allDocumentsPresent = kinds.every(kind => Boolean(finalPaths[kind]));
      if (allDocumentsPresent && String(profile.civil_id_number ?? '').trim() && profile.verification_status !== 'approved') {
        const { error: submitError } = await supabase.rpc('rider_submit_verification');
        if (submitError) throw submitError;
      }
      setPendingDocuments({});
      setNotice('Compliance documents saved securely.');
      await loadAccount();
    } catch(e){setError(errorMessage(e));}
    finally{setAccountBusy(false);}
  }

  async function savePayoutDetails() {
    setAccountBusy(true); setError(''); setNotice('');
    try {
      const method=payout.payout_method??payout.method??'WAMD';
      const holder=String(payout.payout_holder??payout.account_holder_name??'').trim();
      const account=String(payout.payout_account??payout.wamd_number??'').trim();
      const bank=String(payout.payout_bank??payout.bank_name??'').trim();
      const iban=String(payout.payout_iban??payout.iban??'').trim();
      if(!holder || (method==='WAMD' && !account) || (method==='IBAN' && (!bank || !iban))) {
        throw new Error(method==='WAMD' ? 'Enter the account holder name and WAMD number before saving.' : 'Enter the account holder name, bank name and IBAN before saving.');
      }
      const {error}=await supabase.rpc('rider_save_payout_destination',{
        p_method:method,
        p_account_holder_name:holder,
        p_wamd_number:method==='WAMD'?account:null,
        p_bank_name:method==='IBAN'?bank:null,
        p_iban:method==='IBAN'?iban:null,
      });
      if(error)throw error;
      setNotice('Payout account details saved. Changes remain subject to verification.');
      await loadAccount();
    } catch(e){setError(errorMessage(e));}
    finally{setAccountBusy(false);}
  }

  async function requestPayout() {
    const amount = Number(withdrawalAmount);
    if (!Number.isFinite(amount) || amount <= 0) { setError('Enter a valid withdrawal amount.'); return; }
    setAccountBusy(true); setError(''); setNotice('');
    try {
      const { error: payoutError } = await supabase.rpc('rider_request_payout', { p_amount: amount });
      if (payoutError) throw payoutError;
      setWithdrawalAmount('');
      setNotice('Withdrawal request submitted.');
      await loadAccount();
    } catch (e) { setError(errorMessage(e)); }
    finally { setAccountBusy(false); }
  }

  async function markNotificationsRead(ids: string[] | null) {
    setAccountBusy(true);
    try {
      const { error: readError } = await supabase.rpc('mark_notifications_read', { p_ids: ids });
      if (readError) throw readError;
      const { data, error: listError } = await supabase.rpc('my_notifications', { p_limit: 50 });
      if (listError) throw listError;
      setNotifications((data ?? []) as Record<string, any>[]);
    } catch (e) { setError(errorMessage(e)); }
    finally { setAccountBusy(false); }
  }


  function showRiderAlert(title: string, message: string, buttons?: Parameters<typeof Alert.alert>[2]) {
    const localizedButtons = buttons?.map(button => button.text
      ? { ...button, text: localizeRiderCopy(button.text, language) }
      : button);
    Alert.alert(localizeRiderCopy(title, language), localizeRiderCopy(message, language), localizedButtons, { cancelable: true });
  }

  async function acceptTask(task: AvailableTask) {
    if (busy) return;
    if (!riderApproved) {
      setError('Your Rider account must be approved before accepting deliveries.');
      return;
    }

    if (active) {
      showRiderAlert('Finish your current delivery', 'You already have an active delivery. Complete it before accepting another order.');
      return;
    }
    showRiderAlert(
      'Confirm task acceptance',
      'By accepting, you commit to completing this delivery or every delivery in the batch. You cannot cancel an accepted task yourself. Emergencies require RABTA platform review and approval. Do you agree?',
      [
        { text: 'Go back', style: 'cancel' },
        {
          text: 'I agree and accept',
          onPress: () => {
            void performAcceptance(task);
          },
        },
      ],
    );
  }

  async function performAcceptance(task: AvailableTask) {
    if (acceptLockRef.current) return; // one acceptance request at a time, even if the confirmation is tapped twice
    acceptLockRef.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      // One readiness check, immediately before the server transaction. Do not repeat it before the confirmation dialog.
      if (!(await ensureRiderTrackingReady())) { setNotice(''); return; }

      let sequence: string[] | null = null;
      let firstOrderId: string;

      if (task.task_type === 'single') {
        if (!task.order_id) throw new Error('The delivery order ID is missing.');
        firstOrderId = task.order_id;
      } else {
        const batchStops = task.routeOrder ?? task.orders ?? [];
        if (!batchStops.length) throw new Error('This batch has no delivery stops.');
        if (batchStops.some(stop => stop.delivery_lat == null || stop.delivery_lng == null)) {
          throw new Error('Every batch destination needs a map location before acceptance.');
        }
        sequence = batchStops.map(stop => stop.order_id);
        firstOrderId = sequence[0];
      }

      const { data: acceptedTaskId, error: acceptError } = await supabase.rpc('rider_accept_task', {
        p_order_id: firstOrderId,
        p_order_sequence: sequence,
      });
      if (acceptError) {
        if ((acceptError as { code?: string }).code === '23505') {
          throw new Error('You already have an active delivery. Complete it before accepting another order.');
        }
        throw acceptError;
      }
      if (!acceptedTaskId) throw new Error('The server did not return the accepted delivery reference. Please refresh and check your active tasks.');

      // Reflect the committed assignment immediately; the server remains authoritative and refresh fills in details.
      setAvailable(previous => previous.filter(item => item.task_key !== task.task_key));
      setActive({
        id: String(acceptedTaskId),
        task_type: task.task_type,
        status: 'accepted',
        accepted_at: new Date().toISOString(),
        batch_id: task.task_type === 'batch' ? task.task_key : null,
      });
      activeDetailsTaskIdRef.current = null;
      setActiveDetailsTaskId(null);
      setNotice('');
      setTab('active');
      void refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      acceptLockRef.current = false;
    }
  }

  async function updateTask(action: 'pickup' | 'start_delivery') {
    if (!active) return;

    setBusy(true);
    setError('');
    setNotice('');

    try {
      const { error: updateError } = await supabase.rpc(
        'rider_task_action',
        {
          p_task_id: active.id,
          p_action: action,
          p_reason: '',
        },
      );

      if (updateError) throw updateError;

      setNotice('Task updated successfully.');
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }


  async function openNavigation(address?: string | null, lat?: number | null, lng?: number | null) {
    const destination = lat != null && lng != null
      ? `${lat},${lng}`
      : String(address ?? '').trim();
    if (!destination) {
      setError('Address unavailable');
      return;
    }
    const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
    try { await Linking.openURL(url); } catch { setError('Could not open navigation on this device.'); }
  }

  async function openPhoneOrWhatsApp(mobile: string, channel: 'call' | 'whatsapp', orderId?: string) {
    const number = String(mobile ?? '').trim();
    if (!number) {
      setError('Contact number unavailable');
      return;
    }
    if (orderId) {
      const { error: logError } = await supabase.rpc('rider_log_contact', {
        p_order_id: orderId, p_channel: channel, p_lat: null, p_lng: null,
      });
      if (logError) setError(logError.message);
    }
    const digits = number.replace(/\D/g, '');
    const whatsappNumber = digits.startsWith('965') ? digits : `965${digits}`;
    const url = channel === 'call' ? `tel:${number}` : `https://wa.me/${whatsappNumber}`;
    try { await Linking.openURL(url); } catch { setError(channel === 'call' ? 'Could not start a phone call.' : 'Could not open WhatsApp on this device.'); }
  }

  function contactCustomerCare(orderNumber?: string) {
    const message = `Hello RABTA Customer Care, I need help with ${orderNumber ? `order ${orderNumber}` : 'my delivery task'}.`;
    const supportNumber = String(supportSettings.support_whatsapp ?? '').replace(/\D/g, '');
    if (supportNumber) {
      const whatsappNumber = supportNumber.startsWith('965') ? supportNumber : `965${supportNumber}`;
      void Linking.openURL(`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`).catch(() => setError('Could not open WhatsApp on this device.'));
    } else if (supportSettings.support_email) {
      void Linking.openURL(`mailto:${supportSettings.support_email}?subject=${encodeURIComponent('RABTA delivery support')}&body=${encodeURIComponent(message)}`).catch(() => setError('Could not open your email app.'));
    } else {
      setTab('help');
    }
  }

  async function reportDeliveryIssue(stop: TaskStop, selectedReason?: string) {
    if (!active) return;
    if (!(await ensureRiderTrackingReady())) return;
    const reasons = ['Customer unreachable', 'Unsafe location', 'Wrong address', 'Vehicle breakdown', 'Accident or emergency', 'Other'];
    if (selectedReason) {
      setBusy(true); setError(''); setNotice('');
      try {
        const { error: actionError } = await supabase.rpc('rider_task_action', {
          p_task_id: active.id,
          p_action: 'request_reassignment',
          p_reason: (stop.order?.order_number ?? 'Order') + ': ' + selectedReason,
        });
        if (actionError) throw actionError;
        setOpenSkipMenuFor(null);
        setNotice('Task sent to RABTA for review.');
        await refresh();
      } catch (e) { setError(errorMessage(e)); }
      finally { setBusy(false); }
      return;
    }
    showRiderAlert(
      'Report issue / request assistance',
      'This will pause the task and send it to RABTA for review.',
      [
        ...reasons.map(reason => ({
          text: reason,
          onPress: () => {
            void (async () => {
              setBusy(true);
              setError('');
              try {
                const { error: actionError } = await supabase.rpc('rider_task_action', {
                  p_task_id: active.id,
                  p_action: 'request_reassignment',
                  p_reason: `${stop.order?.order_number ?? 'Order'}: ${reason}`,
                });
                if (actionError) throw actionError;
                setNotice('Task sent to RABTA for review.');
                await refresh();
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setBusy(false);
              }
            })();
          },
        })),
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  }

  function renderAvailable(task: AvailableTask) {
    const batch = task.task_type === 'batch';
    const taskStops = task.routeOrder ?? task.orders ?? [];
    // Rider earning comes only from the server-calculated rider_pay; never fall back to the vendor's delivery charge.
    const stopPays: number[] = taskStops.map(stop => (stop.rider_pay == null ? NaN : Number(stop.rider_pay)));
    const pay: number = batch
      ? (stopPays.length > 0 && stopPays.every(p => Number.isFinite(p)) ? Math.round(stopPays.reduce((a, b) => a + b, 0) * 1000) / 1000 : 0)
      : (task.rider_pay == null ? 0 : Number(task.rider_pay));
    const distance = Number(task.roadKm ?? task.distance_km ?? taskStops.reduce((sum, stop) => sum + Number(stop.distance_km ?? 0), 0));
    const eta = Number(task.roadMinutes ?? task.eta_minutes ?? taskStops.reduce((sum, stop) => sum + Number(stop.eta_minutes ?? 0), 0));
    const hasPickupPin = task.pickup_lat != null && task.pickup_lng != null;
    const previewStops = batch
      ? taskStops
      : taskStops.length
        ? taskStops
        : task.delivery_lat != null && task.delivery_lng != null
          ? [{
              order_id: task.order_id ?? task.task_key,
              order_number: task.order_number ?? '',
              customer_name: task.customer_name ?? 'Customer',
              delivery_address: task.delivery_address ?? '',
              delivery_lat: task.delivery_lat,
              delivery_lng: task.delivery_lng,
              distance_km: null,
              eta_minutes: null,
              service_fee: null,
              rider_pay: null,
            }]
          : [];
    const offerMapPoints = [
      ...(hasPickupPin ? [{
        lat: task.pickup_lat,
        lng: task.pickup_lng,
        label: task.vendor_name || localizeRiderCopy('Vendor pickup', language),
        color: '#16834a',
        kind: 'pickup' as const,
      }] : []),
      ...previewStops.map((stop, index) => ({
        lat: stop.delivery_lat,
        lng: stop.delivery_lng,
        label: (stop.customer_name || 'Customer delivery') + ' · ' + (stop.vendor_order_number || stop.order_number),
        color: index === previewStops.length - 1 ? '#d9480f' : '#e09b24',
        kind: 'stop' as const,
        n: index + 1,
      })),
    ];

    const orderCount = batch ? taskStops.length : 1;
    const whenLabel = task.schedule_type === 'scheduled' ? `Scheduled · ${task.scheduled_date ?? ''}` : task.schedule_type === 'same_day' ? 'Same day' : 'Instant';
    const windowLabel = task.window_start ? ` · ${String(task.window_start).slice(0, 5)}–${String(task.window_end ?? '').slice(0, 5)}` : '';
    return (
      <View key={task.task_key} style={styles.jobCard}>
        {offerMapPoints.length > 0 ? (
          <RiderOfferMap height={220} points={offerMapPoints} orderIds={previewStops.map(stop => String(stop.order_id))} />
        ) : null}
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>{task.vendor_name || 'RABTA vendor'}</Text>
            <Ltr style={styles.refText}>{batch ? (task.batch_number ?? '') : refLabel(task.order_number, task.vendor_order_number)}</Ltr>
          </View>
          <Text style={[styles.chip, batch && styles.chipAccent]}>{batch ? 'Bulk' : 'Single'}</Text>
        </View>
        {batch ? (
          <View style={styles.refList}>
            {taskStops.map((stop, index) => (
              <Ltr key={stop.order_id} style={styles.muted}>{index + 1}. {stop.vendor_order_number || stop.order_number}</Ltr>
            ))}
          </View>
        ) : null}
        <View style={styles.payRow}>
          <View>
            <Text style={styles.fieldLabel}>YOUR EARNINGS</Text>
            <Text style={styles.payAmount}>{pay > 0 ? pay.toFixed(3) : 'Price pending'}{pay > 0 ? <Text style={styles.payUnit}> KWD</Text> : null}</Text>
          </View>
        </View>
        <View style={styles.statRow}>
          <View style={styles.stat}><Text style={styles.statValue}>{distance > 0 ? `${distance.toFixed(1)} km` : '—'}</Text><Text style={styles.statLabel}>{batch ? 'Batch route' : 'Vendor → customer'}</Text></View>
          <View style={styles.stat}><Text style={styles.statValue}>{eta > 0 ? `${Math.round(eta)} min` : '—'}</Text><Text style={styles.statLabel}>ETA</Text></View>
          <View style={styles.stat}><Text style={styles.statValue}>{orderCount}</Text><Text style={styles.statLabel}>Orders</Text></View>
        </View>
        <Text style={styles.muted}>{whenLabel}{windowLabel}</Text>
        <Text style={styles.address}>{task.pickup_address || 'Vendor location'}</Text>
        {!riderApproved ? <Text style={styles.notice}>Approved riders can accept jobs. You can browse in the meantime.</Text> : null}
        <Button
          label={busy ? 'Please wait...' : 'Accept order'}
          disabled={busy || !riderApproved || !!active}
          onPress={() => void acceptTask(task)}
        />
      </View>
    );
  }

  function renderTaskProgress(phase: 'pickup' | 'delivery', done: number, total: number) {
    const ref = stops.length > 1 ? `Bulk · ${stops.length} orders` : refLabel(stops[0]?.order?.order_number, stops[0]?.order?.vendor_order_number);
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    return (
      <View style={styles.progressBlock}>
        <View style={styles.cardHeader}>
          <Ltr style={styles.refText}>{ref}</Ltr>
          <Text style={styles.chipBlue}>IN PROGRESS</Text>
        </View>
        <View style={styles.stepRow}>
          <Text style={[styles.stepLabel, phase === 'pickup' && styles.stepLabelOn]}>1 · Pickup stage</Text>
          <Text style={[styles.stepLabel, phase === 'delivery' && styles.stepLabelOn]}>2 · Delivery stage</Text>
        </View>
        <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${pct}%` }]} /></View>
      </View>
    );
  }

  const pickupDisputeReasons = [
    'Item unavailable', 'Customer already collected item', 'Vendor unable to prepare order',
    'Vendor operational issue', 'Vendor has no order', 'Wrong order supplied',
    'Vendor gave incorrect address', 'Vendor refuses to release order', 'Vendor is closed',
    'Order already picked up', 'Vendor mistreatment', 'Unsafe pickup situation',
    'Vehicle breakdown', 'Accident/emergency', 'Other',
  ];
  const customerIssueReasons = ['Customer unreachable', 'Unsafe location', 'Wrong address', 'Vehicle breakdown', 'Accident or emergency', 'Other'];
  const returnReasons: { label: string; value: 'customer_unavailable' | 'customer_requested_return' | 'customer_refused_delivery' | 'unsafe_delivery_location' | 'other' }[] = [
    { label: 'Customer unavailable', value: 'customer_unavailable' },
    { label: 'Customer requested return', value: 'customer_requested_return' },
    { label: 'Customer refused delivery', value: 'customer_refused_delivery' },
    { label: 'Unsafe delivery location', value: 'unsafe_delivery_location' },
    { label: 'Other return reason', value: 'other' },
  ];

  function renderPickupSkipMenu(stop: TaskStop) {
    const key = 'pickup:' + stop.order_id;
    return <View style={styles.dropdownWrap}>
      <Pressable style={[styles.smallButton, styles.skipButton]} onPress={() => setOpenSkipMenuFor(openSkipMenuFor === key ? null : key)}>
        <Text style={styles.smallButtonText}>{openSkipMenuFor === key ? 'Close menu ▴' : 'Skip / dispute ▾'}</Text>
      </Pressable>
      {openSkipMenuFor === key ? <View style={styles.dropdownMenu}>
        {pickupDisputeReasons.map(reason => <Pressable key={reason} style={styles.dropdownItem} disabled={busy} onPress={() => {
          setOpenSkipMenuFor(null);
          void performVerifiedStopAction(stop, 'skip', reason);
        }}><Text style={styles.dropdownItemText}>{reason}</Text></Pressable>)}
      </View> : null}
    </View>;
  }

  function renderCustomerSkipMenu(stop: TaskStop) {
    const key = 'delivery:' + stop.order_id;
    return <View style={styles.dropdownWrap}>
      <Pressable style={[styles.smallButton, styles.skipButton]} onPress={() => setOpenSkipMenuFor(openSkipMenuFor === key ? null : key)}>
        <Text style={styles.smallButtonText}>{openSkipMenuFor === key ? 'Close menu ▴' : 'Skip / dispute ▾'}</Text>
      </Pressable>
      {openSkipMenuFor === key ? <View style={styles.dropdownMenu}>
        <Text style={styles.dropdownHeading}>REPORT AN ISSUE</Text>
        {customerIssueReasons.map(reason => <Pressable key={reason} style={styles.dropdownItem} disabled={busy} onPress={() => {
          setOpenSkipMenuFor(null);
          void reportDeliveryIssue(stop, reason);
        }}><Text style={styles.dropdownItemText}>{reason}</Text></Pressable>)}
        <Text style={styles.dropdownHeading}>REQUEST RETURN TO VENDOR</Text>
        {returnReasons.map(reason => <Pressable key={reason.value} style={styles.dropdownItem} disabled={busy} onPress={() => void requestReturn(stop, reason.value)}>
          <Text style={styles.dropdownItemText}>{reason.label}</Text>
        </Pressable>)}
        <Text style={styles.dropdownHeading}>OTHER ACTIONS</Text>
        <Pressable style={styles.dropdownItem} onPress={() => {
          setOpenSkipMenuFor(null);
          setAddressChangeOpenFor(stop.order_id);
          setAddressChangeLink('');
          setAddressChangeAddress('');
          setAddressChangeLat(null);
          setAddressChangeLng(null);
        }}><Text style={styles.dropdownItemText}>Request address change</Text></Pressable>
        <Pressable style={styles.dropdownItem} onPress={() => {
          setOpenSkipMenuFor(null);
          contactCustomerCare(stop.order?.order_number);
        }}><Text style={styles.dropdownItemText}>Contact Customer Care</Text></Pressable>
      </View> : null}
    </View>;
  }

  function renderActive() {
    if (!active) {
      return (
        <View style={styles.card}>
          <Text style={styles.heading}>No active delivery</Text>
          <Text style={styles.muted}>Accepted deliveries will appear here.</Text>
        </View>
      );
    }

    if (activeDetailsTaskId !== active.id) {
      return (
        <View style={styles.card} accessibilityLiveRegion="polite">
          <Text style={styles.heading}>{t('Preparing your delivery', 'جارٍ تجهيز تفاصيل التوصيل')}</Text>
          <Text style={styles.muted}>{t('Your accepted task is safe. Delivery details are syncing in the background.', 'تم حفظ قبول الطلب. يجري تحديث تفاصيل التوصيل في الخلفية.')}</Text>
          <Pressable accessibilityRole="button" onPress={() => void refreshManually()} style={styles.smallButton}>
            <Text style={styles.smallButtonText}>{t('Retry details', 'إعادة تحميل التفاصيل')}</Text>
          </Pressable>
        </View>
      );
    }

    const pickupResolved = ['picked_up', 'delivered', 'failed', 'returned', 'skipped'];
    const pickupPhaseDone = stops.length > 0 && stops.every(stop => pickupResolved.includes(stop.stop_status));
    const deliveryStops = stops.filter(stop => ['picked_up', 'delivered', 'failed', 'returned'].includes(stop.stop_status));
    const safeIndex = Math.min(activeStopIndex, Math.max(0, deliveryStops.length - 1));
    const currentStop = deliveryStops[safeIndex];
    const currentStatus = String(currentStop?.stop_status ?? '');
    const deliveryResolved = ['delivered', 'failed', 'returned'].includes(currentStatus);
    const customerContact = currentStop ? customerContacts[currentStop.order_id] : undefined;
    const vendorPhone = String(vendorDetails.vendor_phone ?? vendorDetails.vendor_whatsapp ?? '');
    const vendorName = String(vendorDetails.vendor_name ?? 'Vendor details');
    const pickupAddress = String(vendorDetails.pickup_address ?? '');
    const latestAddressChange = currentStop ? deliveryChangeStates[currentStop.order_id] : undefined;
    const pendingAddressChange = latestAddressChange?.status === 'pending' && Boolean(latestAddressChange?.proposed_address);

    if (active.status === 'review_required') {
      return (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{pendingAddressChange ? t('Address change awaiting Admin approval', 'طلب تغيير العنوان بانتظار موافقة الإدارة') : t('Task under RABTA review', 'المهمة قيد مراجعة ربطة')}</Text>
          {pendingAddressChange ? (
            <View style={styles.stopCard}>
              <Text style={styles.fieldLabel}>{t('REQUESTED NEW CUSTOMER ADDRESS', 'العنوان الجديد المطلوب للعميل')}</Text>
              <Text style={styles.address}>{String(latestAddressChange.proposed_address)}</Text>
              <Text style={styles.notice}>{t('Your delivery is paused. Do not travel to the proposed address or continue this delivery until RABTA has reviewed the request.', 'تم إيقاف التوصيل مؤقتاً. لا تتوجه إلى العنوان المقترح ولا تتابع التوصيل حتى تراجع ربطة الطلب.')}</Text>
            </View>
          ) : (
            <Text style={styles.notice}>{t('This task is paused while RABTA reviews the reported issue.', 'تم إيقاف هذه المهمة مؤقتاً أثناء مراجعة ربطة للمشكلة المبلغ عنها.')}</Text>
          )}
          <Button label={t('Contact Customer Care', 'الاتصال بخدمة العملاء')} onPress={() => contactCustomerCare(currentStop?.order?.order_number)} />
        </View>
      );
    }

    if (active.status === 'accepted' || !pickupPhaseDone || activeStopIndex === -1) {
      return (
        <View style={styles.card}>
          {renderTaskProgress('pickup', stops.filter(stop => pickupResolved.includes(stop.stop_status)).length, stops.length)}
          <Text style={styles.fieldLabel}>VENDOR DETAILS</Text>
          <Text style={styles.cardTitle}>{vendorName}</Text>
          {!!vendorDetails.vendor_number && <Ltr style={styles.muted}>{String(vendorDetails.vendor_number)}</Ltr>}
          {!!pickupAddress && <Text style={styles.address}>{pickupAddress}</Text>}
          {!!vendorDetails.pickup_instructions && <Text style={styles.muted}>{String(vendorDetails.pickup_instructions)}</Text>}
          <View style={styles.stopActions}>
            {vendorPhone ? (
              <>
                <Pressable style={styles.smallButton} onPress={() => void openPhoneOrWhatsApp(vendorPhone, 'call')}>
                  <Text style={styles.smallButtonText}>Call vendor</Text>
                </Pressable>
                <Pressable style={styles.smallButton} onPress={() => void openPhoneOrWhatsApp(vendorPhone, 'whatsapp')}>
                  <Text style={styles.smallButtonText}>WhatsApp vendor</Text>
                </Pressable>
              </>
            ) : <Text style={styles.muted}>Vendor contact unavailable</Text>}
            <Pressable style={styles.smallButton} onPress={() => void openNavigation(pickupAddress, vendorDetails.pickup_lat, vendorDetails.pickup_lng)}>
              <Text style={styles.smallButtonText}>↗ Navigate to pickup</Text>
            </Pressable>
          </View>
          <View style={[styles.cardHeader, { marginTop: 18, marginBottom: 4 }]}>
            <Text style={styles.cardTitle}>Packages to collect</Text>
            <Text style={styles.tag}>{stops.filter(stop => pickupResolved.includes(stop.stop_status)).length} / {stops.length}</Text>
          </View>
          {busy && pickupStage ? <Text style={styles.notice} accessibilityLiveRegion="polite">{pickupStage}</Text> : null}
          {stops.map((stop, index) => {
            const status = String(stop.stop_status ?? 'pending');
            const done = pickupResolved.includes(status);
            return (
              <View key={stop.order_id} style={styles.stopCard}>
                <Ltr style={styles.stopTitle}>{index + 1}. {refLabel(stop.order?.order_number, stop.order?.vendor_order_number) || 'Order'}</Ltr>
                <Text style={styles.muted}>{done ? (status === 'skipped' ? 'Reported / skipped' : 'Pickup confirmed') : 'Awaiting vendor handover'}</Text>
                {status === 'pending' ? (
                  <>
                    <View style={[styles.stopCard, { marginTop: 12, borderWidth: 1, borderColor: '#D9A441' }]}>
                      <Text style={styles.fieldLabel}>📷 {t('PICKUP PHOTO PROOF','إثبات صورة الاستلام')}</Text>
                      <Text style={styles.muted}>{t('Take a clear photo of the package at the vendor. When photo proof is required in Admin settings, the camera opens before pickup can be confirmed.','التقط صورة واضحة للطرد لدى المتجر. عند تفعيل إثبات الصور من إعدادات الإدارة، ستفتح الكاميرا قبل تأكيد الاستلام.')}</Text>
                      <Button label={busy ? t('Please wait…','يرجى الانتظار…') : t('Pick up — take photo & confirm','استلام — التقط صورة وأكد')} disabled={busy} onPress={() => pickupStop(stop)} />
                    </View>
                    <View style={styles.stopActions}>{renderPickupSkipMenu(stop)}</View>
                  </>
                ) : null}
              </View>
            );
          })}
          <Text style={styles.muted}>Customer names, phone numbers and delivery addresses remain hidden until the entire pickup stage is resolved.</Text>
          {pickupPhaseDone && activeStopIndex === -1 ? (
            <View style={[styles.customerPager, isRTL && { flexDirection: 'row-reverse' }]}>
              <View style={[styles.pagerArrow, styles.pagerArrowDisabled]}><Text style={styles.pagerArrowText}>{isRTL ? '›' : '‹'}</Text></View>
              <View style={styles.pagerMeta}>
                <Text style={styles.pagerCount}>{t('PICKUP COMPLETE', 'اكتمل الاستلام')}</Text>
                <Text style={styles.pagerLabel}>{t('READY FOR DELIVERY', 'جاهز للتوصيل')}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={t('Go to first customer', 'الانتقال إلى العميل الأول')} onPress={() => setActiveStopIndex(0)} style={styles.pagerArrow}>
                <Text style={styles.pagerArrowText}>{isRTL ? '‹' : '›'}</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      );
    }

    if (!deliveryStops.length) {
      return (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Pickup stage resolved</Text>
          <Text style={styles.muted}>No packages remain for delivery.</Text>
          <Button label="Contact Customer Care" onPress={() => contactCustomerCare()} />
        </View>
      );
    }

    return (
      <View style={styles.card}>
        {renderTaskProgress('delivery', deliveryStops.filter(stop => ['delivered', 'failed', 'returned'].includes(stop.stop_status)).length, deliveryStops.length)}
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>CUSTOMER DELIVERY</Text>
            <Text style={styles.cardTitle}>Order {refLabel(currentStop?.order?.order_number, currentStop?.order?.vendor_order_number)}</Text>
            <Text style={styles.muted}>Delivery {safeIndex + 1} of {deliveryStops.length}</Text>
          </View>
          <Text style={styles.tag}>{currentStatus.replace(/_/g, ' ')}</Text>
        </View>
        {busy && pickupStage ? <Text style={styles.notice} accessibilityLiveRegion="polite">{pickupStage}</Text> : null}
        {currentStop ? (
          <View style={styles.stopCard}>
            <Text style={styles.stopTitle}>{currentStop.order?.customer_name || 'Customer details'}</Text>
            {!!customerContact?.mobile && <Ltr style={styles.muted}>{customerContact.mobile}</Ltr>}
            <Text style={styles.address}>{currentStop.order?.delivery_address || 'Address unavailable'}</Text>
            {!!(currentStop.order as { delivery_instructions?: string } | undefined)?.delivery_instructions && (
              <Text style={styles.muted}>{t('Delivery instructions: ','تعليمات التسليم: ')}{String((currentStop.order as { delivery_instructions?: string }).delivery_instructions)}</Text>
            )}
            <View style={styles.stopActions}>
              {!!customerContact?.mobile ? (
                <>
                  <Pressable style={styles.smallButton} onPress={() => void openPhoneOrWhatsApp(customerContact.mobile, 'call', currentStop.order_id)}>
                    <Text style={styles.smallButtonText}>Call customer</Text>
                  </Pressable>
                  <Pressable style={styles.smallButton} onPress={() => void openPhoneOrWhatsApp(customerContact.mobile, 'whatsapp', currentStop.order_id)}>
                    <Text style={styles.smallButtonText}>WhatsApp customer</Text>
                  </Pressable>
                </>
              ) : <Text style={styles.muted}>Customer contact unavailable</Text>}
              <Pressable style={styles.smallButton} onPress={() => void openNavigation(currentStop.order?.delivery_address, currentStop.order?.delivery_lat, currentStop.order?.delivery_lng)}>
                <Text style={styles.smallButtonText}>↗ Navigate to customer</Text>
              </Pressable>
            </View>
            {currentStatus === 'picked_up' ? (
              <View style={[styles.stopCard, { marginTop: 12, borderWidth: 1, borderColor: '#D9A441' }]}>
                <Text style={styles.fieldLabel}>📷 {t('DROP-OFF PHOTO PROOF','إثبات صورة التسليم')}</Text>
                <Text style={styles.muted}>{t('Take a clear photo showing the package at the customer handover point. When photo proof is required in Admin settings, delivery cannot be confirmed without a successful upload.','التقط صورة واضحة للطرد عند نقطة تسليمه للعميل. عند تفعيل إثبات الصور من إعدادات الإدارة، لن يتم تأكيد التسليم دون رفع الصورة بنجاح.')}</Text>
                <Button label={busy ? t('Please wait…','يرجى الانتظار…') : t('Drop off — take photo & confirm','تسليم — التقط صورة وأكد')} disabled={busy || deliveryChangeStates[currentStop.order_id]?.status === 'return_authorized' || deliveryChangeStates[currentStop.order_id]?.return_status === 'authorized'} onPress={() => completeStop(currentStop)} />
              </View>
            ) : (
              <Text style={styles.success}>{currentStatus.replace(/_/g, ' ')}</Text>
            )}
            {deliveryChangeStates[currentStop.order_id]?.status === 'approved_new_address' ? (
              <Text style={styles.notice}>Customer Care approved the new delivery address. The updated destination is shown above.</Text>
            ) : null}
            {deliveryChangeStates[currentStop.order_id]?.status === 'rejected' ? (
              <View style={styles.stopCard}>
                <Text style={styles.notice}>{t('The requested address change was rejected. The original approved destination remains active; do not use the proposed address.', 'تم رفض طلب تغيير العنوان. يظل عنوان التسليم الأصلي المعتمد سارياً؛ لا تستخدم العنوان المقترح.')}</Text>
                {!!deliveryChangeStates[currentStop.order_id]?.review_note ? (
                  <Text style={styles.muted}>{t('Admin note:', 'ملاحظة الإدارة:')} {String(deliveryChangeStates[currentStop.order_id].review_note)}</Text>
                ) : null}
                <Text style={styles.muted}>{t('If the original destination cannot be reached, submit a new address-change request for a separate review.', 'إذا تعذر الوصول إلى العنوان الأصلي، أرسل طلب تغيير عنوان جديداً لمراجعته بشكل مستقل.')}</Text>
              </View>
            ) : null}
            {(deliveryChangeStates[currentStop.order_id]?.status === 'return_authorized' || deliveryChangeStates[currentStop.order_id]?.return_status === 'authorized') ? (
              <View style={styles.stopCard}>
                <Text style={styles.notice}>Customer Care has authorized a return. Return this package to the vendor location.</Text>
                <Button label="Confirm return at vendor" disabled={busy} onPress={() => void performVerifiedStopAction(currentStop, 'return', 'Customer Care authorized return')} />
              </View>
            ) : null}
            {addressChangeOpenFor === currentStop.order_id ? (
              <View style={styles.stopCard}>
                <Text style={styles.stopTitle}>New customer delivery address</Text>
                <NativeTextInput value={addressChangeLink} onChangeText={value => { setAddressChangeLink(value); setAddressChangeLat(null); setAddressChangeLng(null); }} placeholder="Paste customer Google Maps link or address" placeholderTextColor="#8A958E" style={styles.accountInput}/>
                <Button label={addressChangeResolving ? 'Finding location…' : 'Find customer location'} disabled={addressChangeResolving || !addressChangeLink.trim()} onPress={() => void resolveAddressChangeLink()}/>
                <NativeTextInput value={addressChangeAddress} onChangeText={setAddressChangeAddress} placeholder="Resolved customer address" placeholderTextColor="#8A958E" style={styles.accountInput}/>
                <Text style={styles.muted}>Customer Care approval is required before the rider can continue. The delivery screen has no map; the location is resolved from the pasted link.</Text>
                {addressChangeLat != null && addressChangeLng != null ? <Ltr style={styles.muted}>{addressChangeLat}, {addressChangeLng}</Ltr> : null}
                <Button label="Submit address change for review" disabled={busy || !addressChangeAddress.trim() || addressChangeLat == null || addressChangeLng == null} onPress={() => void submitAddressChange(currentStop)}/>
                <Pressable style={styles.smallButton} onPress={() => setAddressChangeOpenFor(null)}><Text style={styles.smallButtonText}>Cancel</Text></Pressable>
              </View>
            ) : null}
            {!deliveryResolved ? renderCustomerSkipMenu(currentStop) : <Text style={styles.muted}>This delivery has been resolved. Move to the next customer page.</Text>}
          </View>
        ) : null}
        <View style={[styles.customerPager, isRTL && { flexDirection: 'row-reverse' }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={safeIndex === 0 ? t('Back to vendor details', 'العودة إلى بيانات المتجر') : t('Previous customer', 'العميل السابق')}
            onPress={() => setActiveStopIndex(safeIndex > 0 ? safeIndex - 1 : -1)}
            style={styles.pagerArrow}
          >
            <Text style={styles.pagerArrowText}>{isRTL ? '›' : '‹'}</Text>
          </Pressable>
          <View style={styles.pagerMeta}>
            <Text style={styles.pagerCount}>{safeIndex + 1} / {deliveryStops.length}</Text>
            <Text style={styles.pagerLabel}>{t('CUSTOMER','العميل').toUpperCase()}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Next customer', 'العميل التالي')}
            disabled={safeIndex >= deliveryStops.length - 1}
            onPress={() => setActiveStopIndex(Math.min(deliveryStops.length - 1, safeIndex + 1))}
            style={[styles.pagerArrow, safeIndex >= deliveryStops.length - 1 && styles.pagerArrowDisabled]}
          >
            <Text style={styles.pagerArrowText}>{isRTL ? '‹' : '›'}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  async function captureVerifiedLocation(): Promise<CapturedFix> {
    // Only prompt when permission is not already granted (the prompt call itself costs a native round trip on every action).
    let permission = await Location.getForegroundPermissionsAsync();
    if (permission.status !== 'granted') permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      throw new LocationFailure('permission_denied', describeLocationFailure('permission_denied', {}, language));
    }
    const enabled = await Location.hasServicesEnabledAsync();
    if (!enabled) throw new LocationFailure('services_off', describeLocationFailure('services_off', {}, language));
    // Best-effort read of the server's accuracy threshold; the server remains the authority.
    let maxAccuracy = maxAccuracyCache.get() ?? DEFAULT_MAX_ACCURACY_M;
    if (maxAccuracyCache.get() === undefined) {
      try {
        const { data } = await supabase.from('platform_settings').select('setting_value').eq('setting_key', 'rider_location_max_accuracy_m').maybeSingle();
        const n = Number(data?.setting_value);
        if (Number.isFinite(n) && n > 0) { maxAccuracy = n; maxAccuracyCache.set(n); }
      } catch { /* keep default */ }
    }
    const fixes: Location.LocationObject[] = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      // Indoor GPS can fluctuate between readings. Give the receiver a moment
      // to settle before the next high-accuracy sample instead of taking three
      // near-identical fixes back-to-back.
      if (attempt > 0) {
        setPickupStage(t('Improving GPS accuracy', 'جارٍ تحسين دقة GPS'));
        await new Promise<void>(resolve => setTimeout(resolve, 1200));
      }
      let timeout: ReturnType<typeof setTimeout> | undefined;
      let fix: Location.LocationObject;
      try {
        fix = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: true }),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(new LocationFailure('accuracy_unavailable', describeLocationFailure('accuracy_unavailable', {}, language))), 15000);
          }),
        ]);
      } finally {
        if (timeout) clearTimeout(timeout);
      }
      if ((fix as Location.LocationObject & { mocked?: boolean }).mocked) {
        throw new LocationFailure('mock_location', describeLocationFailure('mock_location', {}, language));
      }
      fixes.push(fix);
      if (classifyFix(fix.coords.accuracy, maxAccuracy) === 'ok') break;
    }
    const best = pickBestFix(fixes.map(f => ({ ...f.coords, timestamp: f.timestamp, latitude: f.coords.latitude, longitude: f.coords.longitude })));
    if (!best) throw new LocationFailure('accuracy_unavailable', describeLocationFailure('accuracy_unavailable', {}, language));
    const accuracy = best.accuracy as number;
    const captured: CapturedFix = {
      p_lat: best.latitude,
      p_lng: best.longitude,
      p_accuracy_m: accuracy,
      p_captured_at: new Date(best.timestamp).toISOString(),
    };
    if (classifyFix(accuracy, maxAccuracy) === 'accuracy_poor') {
      throw new LocationFailure('accuracy_poor', describeLocationFailure('accuracy_poor', { accuracyM: accuracy, maxAccuracyM: maxAccuracy }, language), captured);
    }
    return captured;
  }

  async function requestLocationCare(stop: TaskStop, action: 'pickup' | 'skip' | 'deliver' | 'return', reason: string, fix?: { p_lat: number; p_lng: number; p_accuracy_m: number; p_captured_at: string } | null) {
    if (!active) return;
    setBusy(true);
    setError('');
    try {
      const { data, error: careError } = await supabase.rpc('rider_request_location_exception', {
        p_task_id: active.id,
        p_order_id: stop.order_id,
        p_action: action,
        p_reason: reason,
        p_lat: fix?.p_lat ?? null,
        p_lng: fix?.p_lng ?? null,
        p_accuracy_m: fix?.p_accuracy_m ?? null,
      });
      if (careError) throw careError;
      setNotice('Customer Care request submitted. Reference: ' + String(data?.case_number ?? 'submitted'));
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function captureAndUploadDeliveryEvidence(stop: TaskStop, evidenceType: 'pickup' | 'delivery', timer: StageTimer, pendingKey: string | null): Promise<CapturedFix> {
    let path: string;
    let capturedAt: string;
    let photoUri: string | null = null;
    const pending = pendingUploadRef.current.get(pendingKey);
    if (pending) {
      // The photo was uploaded but its evidence record was not confirmed. Reuse only this exact task/order/stage upload.
      path = pending.path;
      capturedAt = pending.capturedAt;
    } else {
      const permission = await ImagePicker.getCameraPermissionsAsync();
      const granted = permission.granted || (await ImagePicker.requestCameraPermissionsAsync()).granted;
      if (!granted) throw new Error('Camera permission is required to submit delivery photo evidence.');
      // Open the camera before waiting for a high-accuracy GPS fix. The final fix is captured after the photo,
      // at the actual handover point, and is reused for both evidence and the verified action when still fresh.
      setPickupStage(t('Opening camera', 'جارٍ فتح الكاميرا'));
      const photo = await timer.time('camera', () => ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.72, base64: false, exif: false, allowsEditing: false }));
      if (photo.canceled || !photo.assets?.[0]?.uri) throw new Error('Photo capture cancelled. The delivery step has not been confirmed.');
      photoUri = photo.assets[0].uri;
      setPickupStage(t('Processing photo', 'جارٍ تجهيز الصورة'));
      capturedAt = new Date().toISOString();
      path = active!.id + '/' + stop.order_id + '/' + evidenceType + '/' + Date.now() + '.jpg';
    }

    setPickupStage(t(evidenceType === 'pickup' ? 'Verifying pickup location' : 'Verifying drop-off location', evidenceType === 'pickup' ? 'جارٍ التحقق من موقع الاستلام' : 'جارٍ التحقق من موقع التسليم'));
    let fix: CapturedFix = await timer.time('gps', () => captureVerifiedLocation());
    timer.note('gpsAccuracyM', fix.p_accuracy_m);

    if (photoUri) {
      // Upload only after the camera has returned and the location sample has been captured.
      // This avoids delaying the camera viewfinder behind repeated GPS acquisition.
      setPickupStage(t('Uploading evidence', 'جارٍ رفع الإثبات'));
      await timer.time('upload', async () => {
        const { bytes, method } = await readLocalFileBytes(photoUri!);
        timer.note('photoKB', Math.round(bytes.byteLength / 1024));
        timer.note('readMethod', method);
        const { error: uploadError } = await supabase.storage.from('delivery-evidence').upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
        if (uploadError) throw uploadError;
      });
      pendingUploadRef.current.remember(pendingKey, { path, capturedAt });
    }

    // If a slow upload consumed most of the server's 60-second GPS freshness window, refresh once before recording evidence.
    if (Date.now() - Date.parse(fix.p_captured_at) > 45000) {
      fix = await timer.time('regps', () => captureVerifiedLocation());
      timer.note('gpsAccuracyM', fix.p_accuracy_m);
    }

    setPickupStage(t(evidenceType === 'pickup' ? 'Confirming pickup' : 'Confirming delivery', evidenceType === 'pickup' ? 'جارٍ تأكيد الاستلام' : 'جارٍ تأكيد التسليم'));
    const { error: recordError } = await timer.time('record', async () => supabase.rpc('rider_record_delivery_evidence', {
      p_task_id: active!.id,
      p_order_id: stop.order_id,
      p_evidence_type: evidenceType,
      p_storage_path: path,
      p_lat: fix.p_lat,
      p_lng: fix.p_lng,
      p_accuracy_m: fix.p_accuracy_m,
      p_captured_at: capturedAt,
    }));
    if (recordError) {
      if (isNetworkFailure(recordError)) throw recordError;
      pendingUploadRef.current.forget(pendingKey);
      try { await supabase.storage.from('delivery-evidence').remove([path]); } catch { /* best-effort orphan cleanup */ }
      throw recordError;
    }
    pendingUploadRef.current.forget(pendingKey);
    return fix;
  }

  async function performVerifiedStopAction(stop: TaskStop, action: 'pickup' | 'skip' | 'deliver' | 'return', reason?: string) {
    if (!active) return;
    if (stopActionLockRef.current) return;
    stopActionLockRef.current = true;
    setBusy(true);
    setPickupStage(t('Preparing delivery step', 'جارٍ تجهيز خطوة التوصيل'));
    setError('');
    setNotice('');
    try {
      if (!(await ensureRiderTrackingReady())) { return; }
      let fix: CapturedFix | null = null;
      const timer = createStageTimer();
      try {
        if (action === 'pickup' || action === 'deliver') {
          let evidenceRequired = evidenceRequiredCache.get();
          if (evidenceRequired === undefined) {
            const { data: evidenceSetting, error: settingError } = await timer.time('settings', async () => supabase
              .from('platform_settings').select('setting_value').eq('setting_key', 'delivery_photo_evidence_required').maybeSingle());
            if (settingError) throw settingError;
            evidenceRequired = Number(evidenceSetting?.setting_value) === 1 || evidenceSetting?.setting_value === true;
            evidenceRequiredCache.set(evidenceRequired);
          }
          const evidenceKey = makeEvidenceKey(active.id, stop.order_id, action);
          if (evidenceRequired && !evidenceStoredRef.current.has(evidenceKey)) {
            // Camera first, then one fresh GPS fix after the photo; reuse it for evidence and the verified action.
            fix = await captureAndUploadDeliveryEvidence(stop, action === 'pickup' ? 'pickup' : 'delivery', timer, evidenceKey);
            evidenceStoredRef.current.remember(evidenceKey);
          } else {
            fix = await timer.time('gps', () => captureVerifiedLocation());
            timer.note('gpsAccuracyM', fix.p_accuracy_m);
          }
        } else {
          fix = await timer.time('gps', () => captureVerifiedLocation());
          timer.note('gpsAccuracyM', fix.p_accuracy_m);
        }

        if (!fix) throw new Error('Location could not be verified. Please try again.');
        const { error: actionError } = await timer.time('verify', async () => supabase.rpc('rider_verified_stop_action', {
          p_task_id: active.id,
          p_order_id: stop.order_id,
          p_action: action,
          ...fix,
          p_reason: reason ?? null,
        }));
        if (actionError) throw actionError;
        evidenceStoredRef.current.forget(makeEvidenceKey(active.id, stop.order_id, action));
        console.log('[rider-diagnostics] ' + action + ' ok ' + JSON.stringify(timer.snapshot()));
        setNotice(action === 'pickup' ? 'Package pickup confirmed.' : action === 'deliver' ? 'Delivery completion recorded.' : action === 'return' ? 'Return recorded at the vendor.' : 'Pickup skip request recorded.');
        if (action === 'pickup' || action === 'deliver') {
          const nextStatus = action === 'pickup' ? 'picked_up' : 'delivered';
          setStops(prev => prev.map(item => item.order_id === stop.order_id ? { ...item, stop_status: nextStatus } : item));
        }
        void refresh();
        if (action === 'pickup') setActiveStopIndex(-1);
      } catch (e) {
        if (!isNetworkFailure(e)) evidenceStoredRef.current.forget(makeEvidenceKey(active.id, stop.order_id, action));
        const rawMessage = errorMessage(e);
        console.log('[rider-diagnostics] ' + action + ' failed ' + JSON.stringify(timer.snapshot()));
        const kind: LocationFailureKind = e instanceof LocationFailure ? e.kind : kindFromServerMessage(rawMessage);
        if (e instanceof LocationFailure && e.fix) fix = e.fix;
        const geofence = parseGeofenceMessage(rawMessage);
        const message = e instanceof LocationFailure ? rawMessage
          : kind === 'outside_radius' && geofence ? describeLocationFailure('outside_radius', geofence, language)
          : kind === 'accuracy_poor' ? describeLocationFailure('accuracy_poor', { accuracyM: fix?.p_accuracy_m, maxAccuracyM: DEFAULT_MAX_ACCURACY_M }, language)
          : rawMessage;
        try {
          const { data: exceptionState, error: exceptionError } = await supabase.rpc('rider_location_exception_status', {
            p_task_id: active.id,
            p_order_id: stop.order_id,
            p_action: action,
          });
          if (!exceptionError && exceptionState?.status === 'authorized') {
            const { error: authorizedActionError } = await supabase.rpc('rider_verified_stop_action', {
              p_task_id: active.id,
              p_order_id: stop.order_id,
              p_action: action,
              p_lat: null,
              p_lng: null,
              p_accuracy_m: null,
              p_captured_at: null,
              p_reason: reason ?? message,
            });
            if (authorizedActionError) throw authorizedActionError;
            setNotice('Customer Care authorized this one-time action. The decision has been recorded.');
            void refresh();
            return;
          }
        } catch (exceptionActionError) {
          setError(errorMessage(exceptionActionError));
          return;
        }
        showRiderAlert(
          kind === 'outside_radius' ? 'You are too far from the stop' : kind === 'services_off' ? 'GPS is turned off' : kind === 'permission_denied' ? 'Location permission needed' : kind === 'accuracy_poor' || kind === 'accuracy_unavailable' ? 'GPS signal too weak' : kind === 'unknown' ? 'Could not complete this step' : 'Location verification failed',
          message,
          [
            ...(allowsCustomerCare(kind) ? [{ text: 'Request Customer Care', onPress: () => void requestLocationCare(stop, action, message, fix) }] : []),
            { text: 'Try again', onPress: () => void performVerifiedStopAction(stop, action, reason) },
            { text: 'Cancel', style: 'cancel' as const },
          ],
        );
      } finally {
        setBusy(false);
        setPickupStage('');
      }
    } finally {
      setBusy(false);
      setPickupStage('');
      stopActionLockRef.current = false;
    }
  }

  async function requestReturn(stop: TaskStop, reason: 'customer_unavailable' | 'customer_requested_return' | 'customer_refused_delivery' | 'unsafe_delivery_location' | 'other') {
    if (!active) return;
    if (!(await ensureRiderTrackingReady())) return;
    setOpenSkipMenuFor(null);
    setBusy(true); setError(''); setNotice('');
    try {
      const { data, error: requestError } = await supabase.rpc('rider_request_return', {
        p_task_id: active.id,
        p_order_id: stop.order_id,
        p_reason: reason,
      });
      if (requestError) throw requestError;
      setNotice('Return request sent to Customer Care. Reference: ' + String(data?.case_number ?? 'submitted'));
      await refresh();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }

  async function resolveAddressChangeLink() {
    const input = addressChangeLink.trim();
    if (!input) { setError('Paste the customer Google Maps link or enter the new address.'); return; }
    setAddressChangeResolving(true); setError('');
    try {
      const { data, error: resolveError } = await supabase.functions.invoke('resolve-google-maps-location', { body: { input } });
      if (resolveError) throw resolveError;
      if (!data?.success || !Number.isFinite(Number(data.lat)) || !Number.isFinite(Number(data.lng))) {
        throw new Error(String(data?.error || 'Google Maps could not resolve this location.'));
      }
      setAddressChangeAddress(String(data.formattedAddress || input));
      setAddressChangeLat(Number(data.lat)); setAddressChangeLng(Number(data.lng));
      setNotice('New customer location found. Verify the pin before submitting it for Customer Care approval.');
    } catch (e) { setError(errorMessage(e)); }
    finally { setAddressChangeResolving(false); }
  }

  async function submitAddressChange(stop: TaskStop) {
    if (!active) return;
    if (!(await ensureRiderTrackingReady())) return;
    if (!addressChangeAddress.trim() || addressChangeLat == null || addressChangeLng == null) {
      setError('Enter the new customer address and pin its exact location on the map.');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const { data, error: requestError } = await supabase.rpc('rider_request_address_change', {
        p_task_id: active.id, p_order_id: stop.order_id, p_proposed_address: addressChangeAddress.trim(),
        p_proposed_lat: addressChangeLat, p_proposed_lng: addressChangeLng,
      });
      if (requestError) throw requestError;
      setAddressChangeOpenFor(null);
      setNotice('Address change request sent to Customer Care. Distance: ' + Math.round(Number(data?.distance_m ?? 0)) + ' m. Approval level: ' + String(data?.approval_level ?? 'Customer Care') + '. Reference: ' + String(data?.case_number ?? 'submitted'));
      await refresh();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }

  async function pickupStop(stop: TaskStop) {
    if (!active) return;
    showRiderAlert(
      'Confirm package pickup',
      `Have you collected ${stop.order?.order_number ?? 'this package'} from the vendor?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Confirm pickup', onPress: () => void performVerifiedStopAction(stop, 'pickup') },
      ],
    );
  }

  async function completeStop(stop: TaskStop) {
    if (!active) return;
    showRiderAlert(
      'Confirm delivery',
      `Have you successfully delivered ${stop.order?.order_number ?? 'this package'} to the customer?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Mark delivered', onPress: () => void performVerifiedStopAction(stop, 'deliver', 'Delivered successfully') },
      ],
    );
  }

  function renderHistory() {
    return (
      <>
        {active ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open your active delivery workflow"
            onPress={() => setTab('active')}
            style={[styles.card, { backgroundColor: '#EAF2FF', borderColor: '#8DB5F2', borderWidth: 1.5 }]}
          >
            <Text style={[styles.cardTitle, { color: '#174A91' }]}>ACTIVE DELIVERY · CONTINUE</Text>
            <Text style={{ color: '#174A91', fontWeight: '800', marginTop: 7, textTransform: 'capitalize' }}>{active.status.replace(/_/g, ' ')}</Text>
            <Text style={styles.muted}>Accepted: {formatDateTime(active.accepted_at, getCurrentLanguage())}</Text>
            <Text style={{ color: '#174A91', fontWeight: '800', marginTop: 9 }}>Return to delivery workflow →</Text>
          </Pressable>
        ) : null}
        {!history.length ? (
          <View style={styles.card}>
            <Text style={styles.muted}>{active ? 'Completed deliveries will appear below.' : 'No completed task history yet.'}</Text>
          </View>
        ) : null}
        {history.map(task => (
      <View key={task.id} style={styles.card}>
        <Text style={styles.cardTitle}>
          {task.task_type === 'batch' ? 'Bulk delivery' : 'Delivery task'}
        </Text>
        {historyRefs[task.id]?.label ? (
          <Text style={styles.muted}>
            {historyRefs[task.id]?.label}
            {(historyRefs[task.id]?.orders ?? []).map(o => o.vendor_order_number).filter(Boolean).length
              ? ' · ' + (historyRefs[task.id]?.orders ?? []).map(o => o.vendor_order_number).filter(Boolean).join(', ')
              : ''}
          </Text>
        ) : null}
        <Text style={[styles.status, { color: '#23834D' }]}>
          ●  {task.status.replace(/_/g, ' ')}
        </Text>
        <Text style={styles.muted}>
          Accepted: {formatDateTime(task.accepted_at, getCurrentLanguage())}
        </Text>
        {task.delivered_at && (
          <Text style={styles.muted}>
            Delivered: {formatDateTime(task.delivered_at, getCurrentLanguage())}
          </Text>
        )}
      </View>
        ))}
      </>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        {tab === 'alerts' ? (
          <View style={styles.notificationHeaderContent}>
            <Pressable accessibilityRole="button" accessibilityLabel={localizeRiderCopy('Back to previous section', language)} onPress={() => setTab(previousTabRef.current)} style={styles.notificationBackButton}>
              <Text style={styles.notificationBackGlyph}>{isRTL ? '→' : '←'}</Text>
            </Pressable>
            <Text style={styles.notificationHeaderTitle}>Notifications</Text>
          </View>
        ) : (
          <>
            <View><Text style={styles.brand}>RABTA</Text><Text style={styles.headerSubtitle}>RIDER APP</Text></View>
            <HeaderControls unread={unreadCount} onBell={() => { previousTabRef.current = tab; setTab('alerts'); }} />
          </>
        )}
      </View>

      {!!pushWarning && <Text style={styles.notice}>{pushWarning}</Text>}
      {!riderApproved && !loading && (
        <Text style={styles.notice}>{approvalNotice}</Text>
      )}

      {!!error && <Text style={styles.error}>{error}</Text>}
      {!!notice && <Text style={styles.success}>{notice}</Text>}
      {loading ? (
        <View style={{ flex: 1 }} />
      ) : (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void refreshManually()} />
          }
        >
          {tab === 'available' && riderApproved ? (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>{t('Rider availability','توفر السائق')}</Text>
                <Text style={[styles.tag, { color: isOnline ? '#16834A' : '#8A5A16' }]}>
                  {isOnline ? t('ONLINE','متصل') : t('OFFLINE','غير متصل')}
                </Text>
              </View>
              <Text style={styles.muted}>{isOnline
                ? t('You are online. New delivery opportunities will appear here automatically.', 'أنت متصل. ستظهر فرص التوصيل الجديدة هنا تلقائياً.')
                : t('Go online to receive delivery offers.', 'اتصل لاستقبال عروض التوصيل.')}</Text>
              <View style={[styles.availabilityControl, isRTL && { flexDirection: 'row-reverse' }]}>
                <View style={styles.availabilityCopy}>
                  <Text style={styles.availabilityState}>{isOnline ? t('You are online', 'أنت متصل') : t('You are offline', 'أنت غير متصل')}</Text>
                  <Text style={styles.muted}>{toggleLabel(availabilityPending, isOnline, language)}</Text>
                </View>
                <View style={styles.availabilitySwitchWrap}>
                  {availabilityBusy ? <ActivityIndicator size="small" color={RABTA_COLORS.primary} /> : null}
                  <Switch
                    value={isOnline}
                    disabled={availabilityBusy || loading}
                    onValueChange={nextOnline => { if (nextOnline !== isOnline) void toggleAvailability(); }}
                    trackColor={{ false: isDark ? '#59665F' : '#C7D0CA', true: '#16834A' }}
                    thumbColor={isOnline ? '#FFFFFF' : (isDark ? '#D9E2DC' : '#F7F9F7')}
                    ios_backgroundColor={isDark ? '#59665F' : '#C7D0CA'}
                    accessibilityLabel={t('Rider availability', 'توفر السائق')}
                    accessibilityHint={isOnline ? t('Stops new delivery offers', 'يوقف عروض التوصيل الجديدة') : t('Starts receiving delivery offers', 'يبدأ استقبال عروض التوصيل')}
                    accessibilityState={{ disabled: availabilityBusy || loading, busy: availabilityBusy }}
                  />
                </View>
              </View>
            </View>
          ) : null}
          {tab === 'available' && refreshFailed && available.length > 0 ? (
            <View style={styles.syncRow} accessibilityLiveRegion="polite">
              <Pressable accessibilityRole="button" onPress={() => void refreshManually()} style={{ marginStart: 12, minHeight: 48, justifyContent: 'center' }}>
                <Text style={styles.buttonText}>{t('Could not update — Retry','تعذر التحديث — أعد المحاولة')}</Text>
              </Pressable>
            </View>
          ) : null}
          {tab === 'available' && (
            available.length
              ? available.map(renderAvailable)
              : (() => {
                  const reason = emptyOffersReason({ online: isOnline, suspendedUntil });
                  if (reason === 'offline') return null;
                  if (refreshFailed) {
                    return (
                      <View style={styles.card} accessibilityLiveRegion="polite">
                        <Text style={styles.heading}>{t('Could not load offers', 'تعذر تحميل العروض')}</Text>
                        <Text style={styles.muted}>{t('This is a connection problem, not an empty list. Your account and accepted tasks are unaffected.', 'هذه مشكلة اتصال وليست قائمة فارغة. حسابك ومهامك المقبولة لم تتأثر.')}</Text>
                        <Pressable accessibilityRole="button" onPress={() => void refreshManually()} style={styles.smallButton}>
                          <Text style={styles.smallButtonText}>{t('Retry','أعد المحاولة')}</Text>
                        </Pressable>
                      </View>
                    );
                  }
                  return (
                    <View style={styles.card} accessibilityLiveRegion="polite">
                      <Text style={styles.heading}>
                        {reason === 'suspended' ? t('Your account is suspended', 'حسابك موقوف مؤقتاً') : reason === 'offline' ? t('You are offline', 'أنت غير متصل') : t('No available deliveries', 'لا توجد طلبات توصيل متاحة')}
                      </Text>
                      <Text style={styles.muted}>
                        {reason === 'suspended'
                          ? t('New offers are paused while your account is suspended. See Account for details and how to appeal.', 'العروض الجديدة متوقفة أثناء إيقاف حسابك. راجع الحساب للتفاصيل وكيفية الاعتراض.')
                          : reason === 'offline'
                            ? t('Go online to receive delivery offers.', 'اتصل لاستقبال عروض التوصيل.')
                            : t('You are online. New delivery opportunities will appear here automatically.', 'أنت متصل. ستظهر هنا فرص التوصيل الجديدة تلقائياً.')}
                      </Text>
                    </View>
                  );
                })()
          )}

          {tab === 'active' && renderActive()}
          {tab === 'history' && renderHistory()}
          {tab === 'help' && (
            <View style={styles.card}>
              <Text style={styles.heading}>{t('Rider Help & Training','مساعدة السائق والتدريب')}</Text>
              <Text style={styles.muted}>{t('Step-by-step guidance for onboarding, accepting tasks and completing deliveries.','إرشادات خطوة بخطوة للتسجيل وقبول المهام وإكمال التوصيل.')}</Text>
              {helpArticles.length ? helpArticles.map(article => {
                const id = String(article.id ?? article.slug);
                const expanded = expandedHelpArticle === id;
                return <View key={id} style={styles.stopCard}>
                  <Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={() => setExpandedHelpArticle(expanded ? null : id)} style={styles.cardHeader}>
                    <Text style={styles.stopTitle}>{language === 'ar' ? String(article.title_ar ?? article.title_en) : String(article.title_en ?? '')}</Text>
                    <Text style={styles.status}>{expanded ? '−' : '+'}</Text>
                  </Pressable>
                  {expanded ? <Text style={[styles.muted,{lineHeight:22,marginTop:10}]}>{language === 'ar' ? String(article.body_ar ?? article.body_en) : String(article.body_en ?? '')}</Text> : null}
                </View>;
              }) : <Text style={styles.muted}>{t('Training guides will appear here when published by RABTA.','ستظهر أدلة التدريب هنا بعد نشرها من ربط.')}</Text>}
              {!!(language==='ar'?supportSettings.support_message_ar:supportSettings.support_message_en)&&<Text style={[styles.muted,{marginTop:14}]}>{language==='ar'?supportSettings.support_message_ar:supportSettings.support_message_en}</Text>}
              {!!(language==='ar'?supportSettings.support_hours_ar:supportSettings.support_hours_en)&&<Text style={styles.muted}>{t('Support hours: ','ساعات الدعم: ')}{language==='ar'?supportSettings.support_hours_ar:supportSettings.support_hours_en}</Text>}
              <View style={styles.stopActions}>
                {!!supportSettings.support_whatsapp&&<Pressable style={styles.smallButton} onPress={()=>void Linking.openURL('https://wa.me/'+supportSettings.support_whatsapp+'?text='+encodeURIComponent('Hello RABTA Support, I need help with my rider account.')).catch(()=>setError('Could not open WhatsApp on this device.'))}><Text style={styles.smallButtonText}>{t('WhatsApp support','دعم واتساب')}</Text></Pressable>}
                {!!supportSettings.support_email&&<Pressable style={styles.smallButton} onPress={()=>void Linking.openURL('mailto:'+supportSettings.support_email+'?subject='+encodeURIComponent('RABTA Rider Support')).catch(()=>setError('Could not open your email app.'))}><Text style={styles.smallButtonText}>{t('Email support','دعم البريد الإلكتروني')}</Text></Pressable>}
              </View>
              {!supportSettings.support_whatsapp&&!supportSettings.support_email&&<Text style={styles.muted}>{t('RABTA support contact details will appear here when configured by an authorized administrator.','ستظهر بيانات الاتصال بدعم ربط هنا بعد إعدادها من قبل مسؤول مخوّل.')}</Text>}
            </View>
          )}
          {tab === 'earnings' && (
            <View style={styles.card}>
              <Text style={styles.heading}>My earnings & payouts</Text>
              <View style={styles.earningsSummary}>
                <Text style={styles.fieldLabel}>AVAILABLE BALANCE</Text>
                <Ltr style={styles.earningsBalance}>{Number(payoutOverview.available_balance ?? payoutOverview.available_amount ?? payoutOverview.available ?? 0).toFixed(3)} KWD</Ltr>
                <Text style={styles.earningsProcessing}>Processing · {Number(payoutOverview.processing_amount ?? Math.max(0, Number(payoutOverview.reserved_balance ?? payoutOverview.processing ?? 0) - Number(payoutOverview.pending_amount ?? 0))).toFixed(3)} KWD</Text>
                {Number(payoutOverview.pending_amount ?? 0) > 0 && (
                  <Text style={styles.earningsAwaiting}>Awaiting approval · {Number(payoutOverview.pending_amount).toFixed(3)} KWD</Text>
                )}
                <View style={styles.earningsPaidRow}>
                  <Text style={styles.earningsPaidLabel}>Total paid</Text>
                  <Ltr style={styles.earningsPaidAmount}>{Number(payoutOverview.paid_amount ?? payoutOverview.paid_balance ?? payoutOverview.paid ?? 0).toFixed(3)} KWD</Ltr>
                </View>
                <View style={styles.earningsLifetimeRow}>
                  <Text style={styles.earningsLifetimeLabel}>Lifetime earnings</Text>
                  <Ltr style={styles.earningsLifetimeAmount}>{Number(payoutOverview.lifetime_earnings ?? earningsOverview.total ?? payoutOverview.total_earnings ?? 0).toFixed(3)} KWD</Ltr>
                </View>
              </View>
              <Text style={styles.fieldLabel}>TASK EARNINGS</Text>
              {earningRows.length ? earningRows.map((row, i) => {
                const status = String(row.status ?? 'unpaid').toLowerCase();
                const paid = status === 'paid';
                const reversed = status === 'reversed';
                return <View key={String(row.id ?? i)} style={[styles.stopCard, paid ? styles.earningPaidCard : styles.earningPendingCard]}>
                  <View style={styles.cardHeader}>
                    <Ltr style={styles.stopTitle}>{refLabel(row.order_number, row.vendor_order_number) || 'Delivery'}</Ltr>
                    <Ltr style={[styles.stopTitle, paid ? styles.earningPaidText : styles.earningPendingText]}>{Number(row.amount ?? 0).toFixed(3)} KWD</Ltr>
                  </View>
                  <Text style={[styles.earningStatus, paid ? styles.earningPaidText : styles.earningPendingText]}>{paid ? 'PAID' : reversed ? 'REVERSED' : status === 'batched' ? 'ALLOCATED TO PAYOUT' : status.toUpperCase().replace(/_/g, ' ')}</Text>
                  <Text style={styles.muted}>{row.vendor_name ? `${row.vendor_name} · ` : ''}{status.replace(/_/g, ' ')} · {row.created_at ? formatDate(row.created_at, getCurrentLanguage()) : ''}</Text>
                </View>;
              }) : <Text style={styles.muted}>No earnings recorded yet.</Text>}
              <Text style={styles.fieldLabel}>REQUEST A WITHDRAWAL</Text>
              <TextInput value={withdrawalAmount} onChangeText={setWithdrawalAmount} keyboardType="decimal-pad" placeholder="Amount in KWD" style={styles.accountInput}/>
              <Button label={accountBusy ? 'Please wait…' : 'Submit withdrawal request'} disabled={accountBusy} onPress={() => void requestPayout()}/>
              <Text style={styles.fieldLabel}>PAYOUT HISTORY</Text>
              {payoutHistory.length ? payoutHistory.map((item, i) => {
                const paid = String(item.status ?? '').toLowerCase() === 'paid';
                return <View key={String(item.id ?? i)} style={[styles.stopCard, paid ? styles.earningPaidCard : styles.earningPendingCard]}>
                  <Text style={[styles.stopTitle, paid ? styles.earningPaidText : styles.earningPendingText]}>{Number(item.amount ?? 0).toFixed(3)} KWD · {String(item.status ?? 'pending').replace(/_/g,' ')}</Text>
                  <Text style={styles.muted}>{String(item.source_type ?? 'manual') === 'automatic' ? 'System payout' : 'Manual withdrawal'} · {item.payout_method ?? 'Payout'} · {item.created_at ? formatDateTime(String(item.created_at), getCurrentLanguage()) : ''}</Text>
                  {!!item.payment_reference && <Text style={styles.muted}>Reference: {String(item.payment_reference)}</Text>}
                  {!!item.rejection_reason && <Text style={styles.earningPendingText}>Reason: {String(item.rejection_reason)}</Text>}
                  {!!item.processed_at && <Text style={styles.muted}>Processed: {formatDateTime(String(item.processed_at), getCurrentLanguage())}</Text>}
                </View>;
              }) : <Text style={styles.muted}>No payout records yet.</Text>}
            </View>
          )}
          {tab === 'profile' && (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Help & training</Text>
                <Text style={styles.muted}>Open help articles, training guides and support contacts.</Text>
                <Button label="Help & training" onPress={() => setTab('help')} />
              </View>
              <View style={styles.card}>
                <View style={styles.cardHeader}><Text style={styles.cardTitle}>Personal & vehicle profile</Text><Text style={styles.tag}>Profile</Text></View>
                {(() => {
                  const complete = isProfileComplete(profile);
                  const readOnly = complete && !editingProfile;
                  // `profile` is the saved server copy; every edit (first save included) goes to the draft.
                  const source = { ...profile, ...profileDraft };
                  const dirty = Object.keys(changedProfileFields(profile, source)).length > 0;
                  const setField = (key: string, v: string) => setProfileDraft(d => ({ ...d, [key]: v }));
                  const ltrKeys = ['civil_id_number','whatsapp_mobile','vehicle_registration'];
                  return <>
                    <Text style={styles.muted}>{readOnly ? 'Your saved details. Press Edit profile to change them.' : 'Keep your personal and vehicle information accurate so RABTA can identify and contact you.'}</Text>
                    {([
                      ['full_name','Full name'],['civil_id_number','Civil ID number'],
                      ['whatsapp_mobile','WhatsApp number'],['vehicle_registration','Vehicle registration number'],
                    ] as const).map(([key,label])=><View key={key} style={{marginTop:10}}>
                      <Text style={styles.fieldLabel}>{label.toUpperCase()}</Text>
                      {readOnly
                        ? (ltrKeys.includes(key) ? <Ltr style={styles.readValue}>{String(profile[key]??'')}</Ltr> : <Text style={styles.readValue}>{String(profile[key]??'')}</Text>)
                        : <TextInput value={String(source[key]??'')} onChangeText={v=>setField(key,v)} keyboardType={key==='civil_id_number'?'number-pad':key==='whatsapp_mobile'?'phone-pad':'default'} style={styles.accountInput}/>}
                    </View>)}
                    <View style={{marginTop:10}}>
                      <Text style={styles.fieldLabel}>NATIONALITY</Text>
                      {readOnly
                        ? <Text style={styles.readValue}>{nationalityLabel(String(profile.nationality??''), language)}</Text>
                        : <Pressable accessibilityRole="button" onPress={()=>{setNationalityQuery('');setNationalityOpen(true);}} style={styles.accountInput}>
                            <Text style={{color: source.nationality ? (isDark ? '#E3ECE6' : '#26342C') : '#8A958E'}}>{source.nationality ? nationalityLabel(String(source.nationality), language) : 'Select nationality'}</Text>
                          </Pressable>}
                    </View>
                    <Text style={styles.fieldLabel}>VEHICLE TYPE</Text>
                    {readOnly
                      ? <Text style={styles.readValue}>{String(profile.vehicle_type??'')}</Text>
                      : <View style={styles.stopActions}>{(['Car','Bike'] as const).map(v=><Pressable key={v} onPress={()=>setField('vehicle_type',v)} style={[styles.smallButton,source.vehicle_type===v&&styles.completeButton]}><Text style={styles.smallButtonText}>{v}</Text></Pressable>)}</View>}
                    {readOnly
                      ? <Button label="Edit profile" disabled={accountBusy} onPress={startProfileEdit}/>
                      : <>
                          <Button label={accountBusy?'Saving…':complete?'Save changes':'Save profile'} disabled={accountBusy||!dirty} onPress={()=>void saveProfileDetails()}/>
                          {complete ? <Pressable style={styles.smallButton} disabled={accountBusy} onPress={cancelProfileEdit}><Text style={styles.smallButtonText}>Cancel</Text></Pressable> : null}
                        </>}
                  </>;
                })()}
              </View>

              <View style={styles.card}>
                <View style={styles.cardHeader}><Text style={styles.cardTitle}>Compliance documents</Text><Text style={styles.tag}>{String(profile.verification_status??'not submitted').replace(/_/g,' ')}</Text></View>
                <Text style={styles.muted}>Upload clear images of both sides of your Civil ID and a current profile photo. Documents are stored privately for authorized compliance review.</Text>
                {([
                  ['civil_id_front_path','Civil ID front'],['civil_id_back_path','Civil ID back'],['profile_photo_path','Rider profile photo'],
                ] as const).map(([key,label])=><View key={key} style={[styles.stopActions,{alignItems:'center',marginTop:12}]}>
                  {pendingDocuments[key] ? <Image accessibilityLabel={label} source={{uri:`data:${pendingDocuments[key]!.mimeType};base64,${pendingDocuments[key]!.base64}`}} style={styles.docThumb}/> : null}
                  <View style={{flex:1}}><Text style={styles.stopTitle}>{label}</Text><Text style={styles.muted}>{pendingDocuments[key] ? 'Ready to save' : profile[key]?'Uploaded ✓':'Not uploaded'}</Text></View>
                  <Pressable disabled={accountBusy} style={styles.smallButton} onPress={()=>chooseRiderImage(key)}><Text style={styles.smallButtonText}>{profile[key]||pendingDocuments[key]?'Replace':'Upload'}</Text></Pressable>
                </View>)}
                <Button label={accountBusy?'Saving…':'Save'} disabled={accountBusy||!canSaveCompliance} onPress={()=>void saveComplianceDocuments()}/>
              </View>

              <View style={styles.card}>
                <View style={styles.cardHeader}><Text style={styles.cardTitle}>Account details</Text><Text style={styles.tag}>Payouts</Text></View>
                <Text style={styles.muted}>Manage the bank or WAMD destination used for rider payouts.</Text>
                <Text style={styles.fieldLabel}>PAYOUT METHOD</Text>
                <View style={styles.stopActions}>{(['WAMD','IBAN'] as const).map(v=><Pressable key={v} onPress={()=>setPayout(p=>({...p,payout_method:v}))} style={[styles.smallButton,(payout.payout_method??payout.method??'WAMD')===v&&styles.completeButton]}><Text style={styles.smallButtonText}>{v}</Text></Pressable>)}</View>
                <Text style={styles.fieldLabel}>ACCOUNT HOLDER</Text><TextInput value={String(payout.payout_holder??payout.account_holder_name??'')} onChangeText={v=>setPayout(p=>({...p,payout_holder:v}))} style={styles.accountInput}/>
                {(payout.payout_method??payout.method??'WAMD')==='WAMD'
                  ? <><Text style={styles.fieldLabel}>WAMD NUMBER</Text><TextInput value={String(payout.payout_account??payout.wamd_number??'')} onChangeText={v=>setPayout(p=>({...p,payout_account:v}))} keyboardType="phone-pad" style={styles.accountInput}/></>
                  : <><Text style={styles.fieldLabel}>BANK NAME</Text><TextInput value={String(payout.payout_bank??payout.bank_name??'')} onChangeText={v=>setPayout(p=>({...p,payout_bank:v}))} style={styles.accountInput}/><Text style={styles.fieldLabel}>IBAN</Text><TextInput value={String(payout.payout_iban??payout.iban??'')} onChangeText={v=>setPayout(p=>({...p,payout_iban:v}))} autoCapitalize="characters" style={styles.accountInput}/></>}
                <Button label={accountBusy?'Saving…':'Save account details'} disabled={accountBusy} onPress={()=>void savePayoutDetails()}/>
              </View>

              {onSignOut?<Pressable style={styles.signOutAccount} onPress={() => { void Promise.allSettled([unregisterRiderPush(), stopRiderBackgroundLocation()]).finally(onSignOut); }}><Text style={styles.signOutAccountText}>Sign out</Text></Pressable>:null}
            </>
          )}
          {tab === 'alerts' && (
            <View style={styles.card}>
              {notifications.some(n=>!n.read_at) && <Button label="Mark all as read" disabled={accountBusy} onPress={()=>void markNotificationsRead(null)}/>}
              {notifications.length ? notifications.map((n,i)=><Pressable key={String(n.id??i)} style={styles.stopCard} onPress={()=>{if(!n.read_at)void markNotificationsRead([String(n.id)]);}}><Text style={styles.stopTitle}>{String(n.title??'RABTA update')}</Text><Text style={styles.muted}>{String(n.body??'')}</Text><Text style={styles.muted}>{n.created_at?formatDateTime(String(n.created_at), getCurrentLanguage()):''}</Text></Pressable>) : <Text style={styles.muted}>No notifications yet.</Text>}
            </View>
          )}

        </ScrollView>
      )}
      <Modal visible={trackingSetupVisible} transparent animationType="fade" onRequestClose={() => setTrackingSetupVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.cardTitle}>{trackingSetupStep === 'notifications' ? 'Enable Rider notifications' : 'Enable location and activity monitoring'}</Text>
            <Text style={styles.muted}>
              {trackingSetupStep === 'notifications'
                ? 'Allow RABTA notifications so new delivery offers can reach you with an audible alert, including when the app is in the background.'
                : 'Allow precise location, background location and Google Activity Recognition on Android (Motion & Fitness on iPhone). Authorized RABTA Admin staff can see your latest location and whether the device detects walking, cycling, running or vehicle activity. Tracking stops when you sign out.'}
            </Text>
            {trackingReady ? <Text style={styles.success}>Location and activity monitoring are active.</Text> : null}
            {trackingSetupError ? <Text style={styles.error}>{trackingSetupError}</Text> : null}
            {trackingSetupStep === 'notifications'
              ? <Button label="Allow notifications" onPress={() => void enableRiderNotifications()} />
              : <Button label="Enable location and activity" onPress={() => void enableRiderLocationAndActivity()} />}
            <Pressable style={styles.smallButton} onPress={() => void Linking.openSettings()}>
              <Text style={styles.smallButtonText}>Open phone settings</Text>
            </Pressable>
            <Pressable style={styles.smallButton} onPress={() => setTrackingSetupVisible(false)}>
              <Text style={styles.smallButtonText}>Not now</Text>
            </Pressable>
            <Text style={styles.muted}>You can browse the app without completing setup, but accepting or progressing a delivery requires location and activity monitoring to be enabled.</Text>
          </View>
        </View>
      </Modal>
      <Modal visible={!!previewDoc} transparent animationType="fade" onRequestClose={() => setPreviewDoc(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.cardTitle}>Check this image</Text>
            <Text style={styles.muted}>Make sure the document is sharp and fully visible. Press Done to use it, or Cancel to discard it.</Text>
            {previewDoc ? <Image accessibilityLabel="Selected image preview" source={{ uri: `data:${previewDoc.mimeType};base64,${previewDoc.base64}` }} style={styles.previewImage} /> : null}
            <Button label="Done" onPress={() => {
              if (!previewDoc) return;
              const { kind, base64, mimeType } = previewDoc;
              setPendingDocuments(p => ({ ...p, [kind]: { base64, mimeType } }));
              setPreviewDoc(null);
              setNotice('Image ready. Press Save to securely update your compliance documents.');
            }} />
            <Pressable style={styles.smallButton} onPress={() => setPreviewDoc(null)}><Text style={styles.smallButtonText}>Cancel</Text></Pressable>
          </View>
        </View>
      </Modal>
      <Modal visible={nationalityOpen} transparent animationType="fade" onRequestClose={() => setNationalityOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.cardTitle}>Select nationality</Text>
            <TextInput value={nationalityQuery} onChangeText={setNationalityQuery} autoFocus placeholder="Search nationality" placeholderTextColor="#8A958E" style={styles.accountInput} />
            <ScrollView keyboardShouldPersistTaps="handled" style={{ marginTop: 8 }}>
              {filterNationalities(nationalityQuery).map(n => (
                <Pressable key={n.en} accessibilityRole="button" style={styles.pickerRow} onPress={() => { setProfileDraft(d => ({ ...d, nationality: n.en })); setNationalityOpen(false); }}>
                  <Text style={styles.stopTitle}>{language === 'ar' ? n.ar : n.en}</Text>
                </Pressable>
              ))}
              {filterNationalities(nationalityQuery).length === 0 ? <Text style={styles.muted}>No matching nationality.</Text> : null}
            </ScrollView>
            <Pressable style={styles.smallButton} onPress={() => setNationalityOpen(false)}><Text style={styles.smallButtonText}>Cancel</Text></Pressable>
          </View>
        </View>
      </Modal>
      {tab !== 'alerts' ? <View style={styles.bottomTabs}>
        {([
          ['available', 'Jobs', '⌂'], ['active', 'Current', '➤'], ['history', 'History', '↺'],
          ['earnings', 'Earnings', '↗'], ['profile', 'Account', '♙'],
        ] as const).map(([value, label, glyph]) => {
          const selected = tab === value || (value === 'profile' && tab === 'help');
          return (
          <Pressable key={value} accessibilityRole="tab" accessibilityLabel={localizeRiderCopy(label, language)} accessibilityState={{ selected }} onPress={() => setTab(value)} style={styles.bottomTab}>
            <Text accessible={false} style={[styles.bottomTabIcon, selected && styles.bottomTabTextActive]}>{glyph}</Text>
            <Text numberOfLines={1} style={[styles.bottomTabText, selected && styles.bottomTabTextActive]}>{label}</Text>
            {value === 'active' && active ? (
              <View style={styles.tabBadge}><Text style={styles.tabBadgeText}>1</Text></View>
            ) : null}
            {value === 'available' && available.length > 0 && !selected ? (
              <View style={styles.tabBadge}><Text style={styles.tabBadgeText}>{available.length > 99 ? '99+' : available.length}</Text></View>
            ) : null}
            {selected ? <View style={styles.bottomTabIndicator} /> : null}
          </Pressable>
          );
        })}
      </View> : null}
    </View>
  );
}

const createRiderStyles = (isDark: boolean, isRTL: boolean) => {
  const palette = isDark ? RABTA_COLORS.dark : RABTA_COLORS.light;
  return StyleSheet.create({
  container: {
    flex: 1,
    direction: isRTL ? 'rtl' : 'ltr',
    backgroundColor: palette.background,
  },
  header: {
    backgroundColor: RABTA_COLORS.primary,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 16,
    paddingBottom: 18,
    paddingHorizontal: 22,
  },
  brand: {
    color: '#FFFFFF',
    fontSize: 27,
    fontWeight: '900',
    letterSpacing: 3,
  },
  signOut: { borderWidth: 1, borderColor: '#78978C', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  signOutText: { color: '#FFFFFF', fontWeight: '700' },
  headerNotification: { width: 42, height: 42, borderRadius: 14, borderWidth: 1, borderColor: '#78978C', alignItems: 'center', justifyContent: 'center', position: 'relative' },
  headerNotificationIcon: { color: '#FFFFFF', fontSize: 23, fontWeight: '800' },
  notificationDot: { position: 'absolute', top: 7, right: 7, width: 8, height: 8, borderRadius: 4, backgroundColor: RABTA_COLORS.accent, borderWidth: 1, borderColor: RABTA_COLORS.primary },
  readValue: { color: palette.text, fontSize: 15, fontWeight: '600', paddingVertical: 4 },
  docThumb: { width: 52, height: 52, borderRadius: 8, marginEnd: 10, backgroundColor: isDark ? '#263B30' : '#EAF1EC' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 18 },
  modalCard: { backgroundColor: palette.surface, borderRadius: 16, padding: 20, maxHeight: '90%', gap: 12 },
  previewImage: { width: '100%', height: 340, borderRadius: 12, resizeMode: 'contain', backgroundColor: isDark ? '#0D1712' : '#F0F4F1', marginVertical: 12 },
  pickerRow: { paddingVertical: 13, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: isDark ? '#34483D' : '#E6E9E5' },
  signOutAccount: { borderWidth: 1, borderColor: isDark ? '#805B5B' : '#D9BABA', borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 2, marginBottom: 18, backgroundColor: isDark ? '#302020' : '#FFF9F8' },
  signOutAccountText: { color: isDark ? '#F0B5B5' : '#8B3434', fontWeight: '800', fontSize: 14 },
  accountInput: { borderWidth: 1, borderColor: isDark ? '#40564A' : '#D8E0D9', borderRadius: 9, paddingHorizontal: 11, paddingVertical: 10, color: palette.text, backgroundColor: palette.surface },
  headerSubtitle: {
    color: '#D7E8DF',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2,
    marginTop: 4,
  },
  notificationHeaderContent: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  notificationHeaderTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  notificationBackButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent', padding: 0 },
  notificationBackGlyph: { width: 44, height: 44, fontSize: 24, lineHeight: 44, fontWeight: '500', color: '#FFFFFF', textAlign: 'center', textAlignVertical: 'center', includeFontPadding: false },
  bottomTabs: { flexDirection: 'row', backgroundColor: palette.surface, borderTopWidth: 1, borderTopColor: isDark ? '#34483D' : '#E4E7E3', paddingTop: 5, paddingBottom: 8, elevation: 12 },
  bottomTab: { position: 'relative', flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', paddingVertical: 5 },
  bottomTabIcon: { color: isDark ? '#AAB9AF' : '#68716B', fontSize: 18, lineHeight: 21, fontWeight: '700', marginBottom: 1 },
  bottomTabText: { color: isDark ? '#AAB9AF' : '#68716B', fontWeight: '700', fontSize: 10 },
  bottomTabTextActive: { color: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary, fontWeight: '900' },
  bottomTabIndicator: { width: 18, height: 3, borderRadius: 2, backgroundColor: RABTA_COLORS.primary, marginTop: 5 },
  content: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  card: {
    backgroundColor: palette.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: palette.outline,
    padding: 16,
    marginBottom: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  cardTitle: {
    color: isDark ? '#F1F5F2' : '#202923',
    fontSize: 17,
    fontWeight: '800',
  },
  tag: {
    color: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary,
    backgroundColor: isDark ? '#263B30' : '#E6F0EA',
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 11,
    fontWeight: '700',
  },
  fieldLabel: {
    color: isDark ? '#AAB9AF' : '#78817A',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginTop: 15,
    marginBottom: 5,
  },
  address: {
    color: isDark ? '#E3ECE6' : '#27322B',
    fontSize: 14,
    lineHeight: 21,
    fontWeight: '500',
  },
  muted: {
    color: palette.muted,
    fontSize: 12,
    lineHeight: 19,
    marginTop: 7,
  },
  stopRow: {
    flexDirection: 'row',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: isDark ? '#2C3D33' : '#EEF0ED',
  },
  stopNumber: {
    color: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary,
    fontWeight: '800',
    marginRight: 10,
  },
  stopTitle: {
    color: palette.text,
    fontSize: 13,
    fontWeight: '700',
  },
  stopCard: {
    padding: 12,
    backgroundColor: isDark ? '#111D17' : '#F7F8F6',
    borderRadius: 10,
    marginTop: 8,
  },
  stopActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 12,
    alignItems: 'flex-start',
  },
  dropdownWrap: { width: '100%', marginTop: 8 },
  dropdownMenu: { marginTop: 7, padding: 8, borderRadius: 11, borderWidth: 1, borderColor: '#D7E0D9', backgroundColor: '#FFFFFF', gap: 5 },
  dropdownHeading: { color: '#8A5A12', fontSize: 10, fontWeight: '900', letterSpacing: 0.8, marginTop: 7, marginBottom: 2 },
  dropdownItem: { paddingVertical: 10, paddingHorizontal: 11, borderRadius: 8, backgroundColor: '#F6F8F6', borderWidth: 1, borderColor: '#E5EBE6' },
  dropdownItemText: { color: isDark ? '#E3ECE6' : '#294337', fontSize: 12, fontWeight: '700' },
  earningsSummary: { marginTop: 12, padding: 15, borderRadius: 13, backgroundColor: '#F1F7F2', borderWidth: 1, borderColor: '#CFE1D3' },
  earningsBalance: { color: '#17613D', fontSize: 30, fontWeight: '900', marginTop: 2 },
  earningsProcessing: { color: isDark ? '#E7B66D' : '#9A5B0B', fontSize: 12, fontWeight: '700', marginTop: 4 },
  earningsAwaiting: { color: isDark ? '#E7B66D' : '#9A5B0B', fontSize: 11, fontWeight: '600', marginTop: 3 },
  earningsPaidRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#D8E6DB' },
  earningsPaidLabel: { color: '#17613D', fontSize: 12, fontWeight: '800' },
  earningsPaidAmount: { color: '#17613D', fontSize: 15, fontWeight: '900' },
  earningsLifetimeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 9, paddingTop: 9, borderTopWidth: 1, borderTopColor: '#D8E6DB' },
  earningsLifetimeLabel: { color: isDark ? '#B7C9BC' : '#62766A', fontSize: 11, fontWeight: '700' },
  earningsLifetimeAmount: { color: isDark ? '#D8E5DC' : '#41594A', fontSize: 13, fontWeight: '800' },
  earningPaidCard: { backgroundColor: '#EAF5ED', borderWidth: 1, borderColor: '#BBDCC4' },
  earningPendingCard: { backgroundColor: '#FFF5E8', borderWidth: 1, borderColor: '#EAD0A9' },
  earningPaidText: { color: '#17613D' },
  earningPendingText: { color: '#955A0B' },
  earningStatus: { fontSize: 10, fontWeight: '900', letterSpacing: 0.7, marginTop: 4 },
  mapToggle: { minHeight: 48, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 4 },
  mapToggleText: { color: isDark ? '#9CD3AD' : '#16834A', fontWeight: '700', fontSize: 13 },
  smallButton: {
    minHeight: 48,
    justifyContent: 'center',
    backgroundColor: isDark ? '#202F27' : '#FFFFFF',
    borderWidth: 1,
    borderColor: isDark ? '#60796A' : '#B8C9BD',
    paddingVertical: 10,
    paddingHorizontal: 13,
    borderRadius: 11,
  },
  completeButton: {
    backgroundColor: isDark ? '#263F30' : '#EDF6EF',
    borderColor: isDark ? '#76A987' : '#78A889',
  },
  skipButton: {
    backgroundColor: isDark ? '#3A2C1D' : '#FFF7EB',
    borderColor: isDark ? '#A47A42' : '#D8B783',
  },
  smallButtonText: {
    color: isDark ? '#E3ECE6' : '#294337',
    fontSize: 12,
    fontWeight: '700',
  },
  status: {
    color: isDark ? RABTA_COLORS.primaryOnDark : RABTA_COLORS.primary,
    fontWeight: '800',
    textTransform: 'capitalize',
    marginTop: 8,
  },
  heading: {
    color: palette.text,
    fontSize: 17,
    fontWeight: '800',
  },
  button: {
    backgroundColor: isDark ? '#21352A' : '#F1F6F2',
    borderWidth: 1,
    borderColor: isDark ? '#6D957B' : '#91AD99',
    paddingVertical: 13,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 16,
  },
  buttonPressed: { opacity: 0.72, transform: [{ scale: 0.99 }] },
  disabled: {
    opacity: 0.4,
  },
  availabilityControl: { minHeight: 68, marginTop: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: isDark ? '#496354' : '#D5E2D9', backgroundColor: isDark ? '#1B2B23' : '#F5F8F5', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  availabilityCopy: { flex: 1, gap: 3 },
  availabilityState: { color: isDark ? '#E3ECE6' : '#20372A', fontSize: 15, fontWeight: '800' },
  availabilitySwitchWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 56, justifyContent: 'flex-end' },
  syncRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 6 },
  buttonText: {
    color: isDark ? '#D5EBDD' : RABTA_COLORS.primary,
    fontSize: 14,
    fontWeight: '800',
  },
  notice: {
    color: isDark ? '#E7B66D' : '#805600',
    backgroundColor: isDark ? '#392D1B' : '#FFF1D6',
    padding: 13,
    margin: 12,
    borderRadius: 10,
    lineHeight: 19,
  },
  error: {
    color: '#A42626',
    backgroundColor: isDark ? '#3A211F' : '#FCE8E6',
    padding: 12,
    margin: 12,
    borderRadius: 10,
  },
  success: {
    color: isDark ? RABTA_COLORS.primaryOnDark : '#17613D',
    backgroundColor: isDark ? '#20392B' : '#E4F3E9',
    padding: 12,
    margin: 12,
    borderRadius: 10,
  },
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  jobCard: { backgroundColor: palette.surface, borderRadius: 20, borderWidth: 1, borderColor: palette.outline, padding: 16, marginBottom: 12, gap: 12 },
  refText: { color: isDark ? '#E3ECE6' : '#0E1A2B', fontWeight: '800', fontSize: 14, marginTop: 2 },
  refList: { gap: 2 },
  chip: { backgroundColor: isDark ? '#12352D' : '#E6F6F1', color: isDark ? '#2DD4A8' : '#00574A', fontWeight: '800', fontSize: 12, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, overflow: 'hidden' },
  chipAccent: { backgroundColor: isDark ? '#3A2A06' : '#FFF3D6', color: isDark ? '#FFB020' : '#6B4600' },
  chipBlue: { backgroundColor: '#EAF2FF', color: '#174A91', fontWeight: '800', fontSize: 11, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, overflow: 'hidden', letterSpacing: 1 },
  payRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  payAmount: { color: isDark ? '#F1F5F2' : '#0E1A2B', fontSize: 32, fontWeight: '900', letterSpacing: -0.5 },
  payUnit: { fontSize: 14, fontWeight: '700', color: isDark ? '#AAB9AF' : '#5B6B77' },
  statRow: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, backgroundColor: isDark ? '#14201A' : '#F6F8F7', borderRadius: 14, paddingVertical: 10, alignItems: 'center' },
  statValue: { color: isDark ? '#F1F5F2' : '#0E1A2B', fontWeight: '800', fontSize: 15 },
  statLabel: { color: isDark ? '#AAB9AF' : '#5B6B77', fontSize: 11, fontWeight: '600', marginTop: 2 },
  progressBlock: { backgroundColor: '#EAF2FF', borderColor: '#8DB5F2', borderWidth: 1, borderRadius: 18, padding: 14, marginBottom: 14, gap: 8 },
  stepRow: { flexDirection: 'row', justifyContent: 'space-between' },
  stepLabel: { color: '#5B7BA8', fontWeight: '700', fontSize: 12 },
  stepLabelOn: { color: '#174A91', fontWeight: '900' },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: '#CFE0F7', overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: '#174A91' },
  resumeCard: { backgroundColor: '#174A91', borderRadius: 22, padding: 18, marginBottom: 16, gap: 4 },
  resumeKicker: { color: '#BFD6F5', fontSize: 11, fontWeight: '800', letterSpacing: 2 },
  resumeTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '900' },
  resumeSub: { color: '#DCE9FB', fontWeight: '700', textTransform: 'capitalize' },
  customerPager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', marginTop: 14, paddingHorizontal: 2 },
  pagerArrow: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF4EE', borderWidth: 1, borderColor: '#9DBEAA', padding: 0 },
  pagerArrowDisabled: { opacity: 0.35 },
  pagerArrowText: { width: 48, height: 48, color: '#087C56', fontSize: 26, lineHeight: 48, fontWeight: '700', textAlign: 'center', textAlignVertical: 'center', includeFontPadding: false },
  pagerMeta: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  pagerCount: { color: isDark ? '#E3ECE6' : '#20372A', fontSize: 14, fontWeight: '900', fontVariant: ['tabular-nums'] },
  pagerLabel: { color: isDark ? '#AAB9AF' : '#7A877E', fontSize: 9, fontWeight: '900', letterSpacing: 1.2 },
  tabBadge: { position: 'absolute', top: 0, right: '25%', minWidth: 16, height: 16, paddingHorizontal: 3, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: RABTA_COLORS.accent, borderWidth: 1, borderColor: '#FFFFFF' },
  tabBadgeText: { color: '#173B2B', fontSize: 9, fontWeight: '900', lineHeight: 12 },
  });
};
