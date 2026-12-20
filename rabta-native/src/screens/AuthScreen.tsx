import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
  View,
} from 'react-native';
import {
  signIn,
  signUpRider,
  signUpVendor,
} from '../lib/auth';

import { useRabtaPreferences } from '../lib/preferences';

const AUTH_ARABIC: Record<string,string> = {
  'RABTA RIDER':'سائق ربط','Manage your deliveries.':'إدارة عمليات التوصيل الخاصة بك.',
  'Create your RABTA account.':'أنشئ حسابك في ربط.','Full name':'الاسم الكامل','Enter your full name':'أدخل اسمك الكامل',
  'WhatsApp mobile number':'رقم الهاتف على واتساب','Enter mobile number':'أدخل رقم الهاتف','Email address':'البريد الإلكتروني',
  'Enter your email':'أدخل بريدك الإلكتروني','Password':'كلمة المرور','Minimum 8 characters':'8 أحرف على الأقل',
  'Enter your password':'أدخل كلمة المرور','Create account':'إنشاء حساب','Sign in securely':'تسجيل الدخول بأمان',
  'Already have an account? Sign in':'لديك حساب بالفعل؟ تسجيل الدخول','New to RABTA? Create an account':'مستخدم جديد في ربط؟ أنشئ حسابًا',
  'BUSINESS, LINKED.':'أعمالك، مترابطة.','Enter your email address and password.':'أدخل بريدك الإلكتروني وكلمة المرور.',
  'Password must contain at least 8 characters.':'يجب ألا تقل كلمة المرور عن 8 أحرف.',
  'Enter your full name and WhatsApp mobile number.':'أدخل اسمك الكامل ورقم هاتفك على واتساب.',
  'Account created. Your rider profile is being prepared.':'تم إنشاء الحساب. جارٍ إعداد ملف السائق الخاص بك.',
  'Account created. Check your email to confirm it, then sign in.':'تم إنشاء الحساب. تحقق من بريدك الإلكتروني لتأكيده، ثم سجل الدخول.',
  'Something went wrong.':'حدث خطأ ما.',
  'Invalid login credentials':'بيانات تسجيل الدخول غير صحيحة.',
  'Email not confirmed':'لم يتم تأكيد البريد الإلكتروني بعد.',
  'User already registered':'هذا البريد الإلكتروني مسجل بالفعل.',
  'Password should be at least 8 characters':'يجب ألا تقل كلمة المرور عن 8 أحرف.',
  'Email rate limit exceeded':'تم تجاوز عدد محاولات البريد الإلكتروني. حاول لاحقًا.',
  'Public administrator registration is disabled.':'تسجيل حسابات المسؤولين غير متاح للعامة.',
  'Clothing/Fashion':'الملابس والأزياء','Footwear':'الأحذية','Beauty':'الجمال والعناية',
  'Books':'الكتب','Food':'الطعام','Other':'أخرى',
  "Business account created successfully.": "تم إنشاء حساب النشاط بنجاح.",
  "Business category": "فئة النشاط",
  "Business mobile number": "رقم هاتف النشاط",
  "Business name": "اسم النشاط",
  "Enter your business name": "أدخل اسم نشاطك",
  "Enter your business name and mobile number.": "أدخل اسم نشاطك ورقم هاتفك.",
  "Hide password": "إخفاء كلمة المرور",
  "Show password": "إظهار كلمة المرور",
  "Manage your business orders.": "أدر طلبات نشاطك.",
  "RABTA BUSINESS": "أعمال ربط",
  "RABTA MANAGEMENT": "إدارة ربط",
  "Registration received. Check your email to confirm your account, then sign in.": "تم استلام التسجيل. تحقق من بريدك الإلكتروني لتأكيد حسابك ثم سجّل الدخول.",
  "Secure access for authorized administrators.": "دخول آمن للمسؤولين المخوّلين.",
  "Select business category": "اختر فئة النشاط",
  "Select your business category.": "اختر فئة نشاطك.",
  "Switch language to Arabic": "التبديل إلى العربية",
  "Switch language to English": "التبديل إلى الإنجليزية",
};
function authCopy(value:string, language:'en'|'ar') {
  if(language!=='ar') return value;
  return AUTH_ARABIC[value] ?? value;
}
function Text(props: React.ComponentProps<typeof NativeText>) {
  const {language,isRTL}=useRabtaPreferences();
  const children=React.Children.map(props.children,child=>typeof child==='string'?authCopy(child,language):child);
  return <NativeText {...props} style={[{writingDirection:isRTL?'rtl':'ltr',textAlign:isRTL?'right':'left'},props.style]}>{children}</NativeText>;
}
function TextInput(props: React.ComponentProps<typeof NativeTextInput>) {
  const {language,isRTL}=useRabtaPreferences();
  const ltrField=props.keyboardType==='email-address'||props.keyboardType==='phone-pad'||props.secureTextEntry;
  return <NativeTextInput {...props} placeholder={typeof props.placeholder==='string'?authCopy(props.placeholder,language):props.placeholder}
    style={[{writingDirection:ltrField?'ltr':isRTL?'rtl':'ltr',textAlign:ltrField?'left':isRTL?'right':'left'},props.style]}/>;
}

type AppRole = 'rider' | 'vendor' | 'admin';
type AuthMode = 'login' | 'register';

type Props = {
  role: AppRole;
  onAuthenticated: () => void;
};

const categories = [
  'Clothing/Fashion',
  'Footwear',
  'Beauty',
  'Books',
  'Food',
  'Other',
];

const roleDetails = {
  rider: {
    title: 'RABTA RIDER',
    subtitle: 'Manage your deliveries.',
  },
  vendor: {
    title: 'RABTA BUSINESS',
    subtitle: 'Manage your business orders.',
  },
  admin: {
    title: 'RABTA MANAGEMENT',
    subtitle: 'Secure access for authorized administrators.',
  },
};

export default function AuthScreen({ role, onAuthenticated }: Props) {
  const { language, isRTL, setLanguage } = useRabtaPreferences();
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mobile, setMobile] = useState('');
  const [category, setCategory] = useState('');
  const [showCategories, setShowCategories] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const details = roleDetails[role];
  const registering = mode === 'register' && role !== 'admin';

  async function handleSubmit() {
    setError('');
    setNotice('');

    if (!email.trim() || !password) {
      setError(authCopy('Enter your email address and password.',language));
      return;
    }

    if (password.length < 8) {
      setError(authCopy('Password must contain at least 8 characters.',language));
      return;
    }

    if (registering && (!name.trim() || !mobile.trim())) {
      setError(
        role === 'rider'
          ? authCopy('Enter your full name and WhatsApp mobile number.',language)
          : 'Enter your business name and mobile number.',
      );
      return;
    }

    if (registering && role === 'vendor' && !category) {
      setError('Select your business category.');
      return;
    }

    setLoading(true);

    try {
      if (registering && role === 'rider') {
        const { data, error: signupError } = await signUpRider(
          name,
          email,
          password,
          mobile,
        );

        if (signupError) throw signupError;

        if (data.session) {
          setNotice('Account created. Your rider profile is being prepared.');
          onAuthenticated();
        } else {
          setMode('login');
          setPassword('');
          setNotice('Account created. Check your email to confirm it, then sign in.');
        }

        return;
      }

      if (registering && role === 'vendor') {
        const result = await signUpVendor(
          name,
          email,
          password,
          mobile,
          category,
        );

        if (result.data.session) {
          setNotice('Business account created successfully.');
          onAuthenticated();
        } else {
          setMode('login');
          setPassword('');
          setNotice('Registration received. Check your email to confirm your account, then sign in.');
        }

        return;
      }

      const { error: loginError } = await signIn(email, password);

      if (loginError) throw loginError;

      onAuthenticated();
    } catch (err) {
      setError(authCopy(err instanceof Error ? err.message : 'Something went wrong.',language));
    } finally {
      setLoading(false);
    }
  }

  function switchMode(next: AuthMode) {
    setMode(next);
    setError('');
    setNotice('');
    setShowCategories(false);
  }

  return (
    <KeyboardAvoidingView
      style={[styles.screen,{direction:isRTL?'rtl':'ltr'}]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable accessibilityRole="button" accessibilityLabel={language==='en'?'Switch language to Arabic':'Switch language to English'} onPress={()=>setLanguage(language==='en'?'ar':'en')} style={styles.languageSwitch}>
          <Text style={styles.languageSwitchText}>{language==='en'?'العربية':'EN'}</Text>
        </Pressable>
        <View style={styles.brandMark}>
          <Text style={styles.brandLetter}>R</Text>
        </View>

        <Text style={styles.brand}>RABTA</Text>
        <Text style={styles.role}>{details.title}</Text>
        <Text style={styles.subtitle}>
          {registering ? 'Create your RABTA account.' : details.subtitle}
        </Text>

        <View style={styles.form}>
          {registering && (
            <>
              <Text style={styles.label}>
                {role === 'rider' ? 'Full name' : 'Business name'}
              </Text>
              <TextInput
                style={styles.input}
                value={name}
                onChangeText={setName}
                placeholder={role === 'rider' ? 'Enter your full name' : 'Enter your business name'}
                placeholderTextColor="#858585"
                autoCapitalize="words"
              />

              <Text style={styles.label}>
                {role === 'rider' ? 'WhatsApp mobile number' : 'Business mobile number'}
              </Text>
              <TextInput
                style={styles.input}
                value={mobile}
                onChangeText={setMobile}
                placeholder="Enter mobile number"
                placeholderTextColor="#858585"
                keyboardType="phone-pad"
              />

              {role === 'vendor' && (
                <>
                  <Text style={styles.label}>Business category</Text>
                  <Pressable
                    style={styles.input}
                    onPress={() => setShowCategories(!showCategories)}
                  >
                    <Text style={category ? styles.selectedText : styles.placeholder}>
                      {category || 'Select business category'}
                    </Text>
                  </Pressable>

                  {showCategories && (
                    <View style={styles.categoryList}>
                      {categories.map((item) => (
                        <Pressable
                          key={item}
                          style={styles.categoryItem}
                          onPress={() => {
                            setCategory(item);
                            setShowCategories(false);
                          }}
                        >
                          <Text style={styles.categoryText}>{item}</Text>
                        </Pressable>
                      ))}
                    </View>
                  )}
                </>
              )}
            </>
          )}

          <Text style={styles.label}>Email address</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="Enter your email"
            placeholderTextColor="#858585"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />

          <Text style={styles.label}>Password</Text>
          <View style={styles.passwordField}>
            <TextInput
              style={[styles.input, styles.passwordInput]}
              value={password}
              onChangeText={setPassword}
              placeholder={registering ? 'Minimum 8 characters' : 'Enter your password'}
              placeholderTextColor="#858585"
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showPassword ? (language === 'ar' ? 'إخفاء كلمة المرور' : 'Hide password') : (language === 'ar' ? 'إظهار كلمة المرور' : 'Show password')}
              accessibilityState={{ expanded: showPassword }}
              onPress={() => setShowPassword(value => !value)}
              style={styles.passwordToggle}
              hitSlop={10}
            >
              <Text style={styles.passwordToggleText}>{showPassword ? '◉' : '◎'}</Text>
            </Pressable>
          </View>

          {!!error && <Text style={styles.error}>{error}</Text>}
          {!!notice && <Text style={styles.notice}>{notice}</Text>}

          <Pressable
            style={({ pressed }) => [
              styles.button,
              pressed && styles.buttonPressed,
              loading && styles.buttonDisabled,
            ]}
            onPress={handleSubmit}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.buttonText}>
                {registering ? 'Create account' : 'Sign in securely'}
              </Text>
            )}
          </Pressable>

          {role !== 'admin' && (
            <Pressable
              style={styles.modeButton}
              onPress={() => switchMode(registering ? 'login' : 'register')}
              disabled={loading}
            >
              <Text style={styles.modeText}>
                {registering
                  ? 'Already have an account? Sign in'
                  : 'New to RABTA? Create an account'}
              </Text>
            </Pressable>
          )}

          {role === 'admin' && (
            <Text style={styles.footnote}>
              Public administrator registration is disabled.
            </Text>
          )}
        </View>

        <Text style={styles.footer}>
          BUSINESS, LINKED.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#F7F7F5',
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingVertical: 40,
  },
  languageSwitch: { alignSelf: 'flex-end', minWidth: 48, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: '#E8F0EB', alignItems: 'center', marginBottom: 16 },
  languageSwitchText: { color: '#173F35', fontSize: 13, fontWeight: '800' },
  brandMark: {
    alignSelf: 'center',
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: '#173F35',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  brandLetter: {
    color: '#FFFFFF',
    fontSize: 36,
    fontWeight: '800',
  },
  brand: {
    textAlign: 'center',
    color: '#173F35',
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 3,
  },
  role: {
    textAlign: 'center',
    color: '#242824',
    fontSize: 15,
    fontWeight: '700',
    marginTop: 28,
  },
  subtitle: {
    textAlign: 'center',
    color: '#666D68',
    fontSize: 14,
    marginTop: 9,
    marginBottom: 24,
  },
  form: {
    width: '100%',
  },
  label: {
    color: '#303832',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
    marginTop: 16,
  },
  input: {
    minHeight: 54,
    borderWidth: 1,
    borderColor: '#D6DDD8',
    borderRadius: 12,
    paddingHorizontal: 15,
    justifyContent: 'center',
    color: '#202820',
    backgroundColor: '#FFFFFF',
    fontSize: 15,
  },
  passwordField: { position: 'relative', justifyContent: 'center' },
  passwordInput: { paddingRight: 54 },
  passwordToggle: { position: 'absolute', right: 8, top: 0, bottom: 0, width: 42, alignItems: 'center', justifyContent: 'center' },
  passwordToggleText: { color: '#52635A', fontSize: 21, fontWeight: '700' },
  selectedText: {
    color: '#202820',
    fontSize: 15,
  },
  placeholder: {
    color: '#858585',
    fontSize: 15,
  },
  categoryList: {
    borderWidth: 1,
    borderColor: '#D6DDD8',
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    marginTop: 6,
    overflow: 'hidden',
  },
  categoryItem: {
    paddingVertical: 13,
    paddingHorizontal: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#EDF0ED',
  },
  categoryText: {
    color: '#303832',
    fontSize: 14,
  },
  button: {
    height: 54,
    borderRadius: 14,
    backgroundColor: '#173F35',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 28,
  },
  buttonPressed: {
    opacity: 0.85,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  modeButton: {
    paddingVertical: 18,
    alignItems: 'center',
  },
  modeText: {
    color: '#173F35',
    fontSize: 14,
    fontWeight: '700',
  },
  error: {
    color: '#B3261E',
    fontSize: 13,
    marginTop: 14,
  },
  notice: {
    color: '#176B45',
    fontSize: 13,
    marginTop: 14,
  },
  footnote: {
    color: '#666D68',
    textAlign: 'center',
    fontSize: 12,
    marginTop: 18,
  },
  footer: {
    color: '#7B827D',
    textAlign: 'center',
    fontSize: 11,
    marginTop: 42,
  },
});