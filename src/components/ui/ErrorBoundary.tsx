import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isFirestorePermissionError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    isFirestorePermissionError: false,
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let parsedMessage = error.message || 'حدث خطأ غير متوقع في التطبيق.';
    let isFirestorePermissionError = false;

    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed === 'object' && 'operationType' in parsed && 'error' in parsed) {
        const rawErr = String(parsed.error || '');
        if (rawErr.toLowerCase().includes('permission') || rawErr.toLowerCase().includes('insufficient')) {
          isFirestorePermissionError = true;
          parsedMessage = 'تعذر الوصول إلى البيانات المطلوبة في قاعدة البيانات بسبب قيود الصلاحيات.';
        } else {
          parsedMessage = rawErr || parsedMessage;
        }
      }
    } catch {
      if (
        parsedMessage.toLowerCase().includes('missing or insufficient permissions') ||
        parsedMessage.toLowerCase().includes('permission-denied')
      ) {
        isFirestorePermissionError = true;
        parsedMessage = 'تعذر الوصول إلى البيانات المطلوبة بسبب قيود الصلاحيات.';
      }
    }

    return {
      hasError: true,
      errorMessage: parsedMessage,
      isFirestorePermissionError,
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[ErrorBoundary] Uncaught error:', error, errorInfo);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleGoHome = () => {
    window.location.href = '/';
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-slate-50 flex items-center justify-center p-4 font-tajawal"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-lg p-6 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-red-50 text-red-600 flex items-center justify-center">
              <AlertTriangle className="w-7 h-7" />
            </div>

            <div className="space-y-1.5">
              <h1 className="text-xl font-bold font-cairo text-slate-900">
                {this.state.isFirestorePermissionError
                  ? 'تعذر قراءة أو حفظ البيانات'
                  : 'حدث خلل غير متوقع'}
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                {this.state.errorMessage}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="button"
                onClick={this.handleReload}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary-600 text-white text-sm font-bold hover:bg-primary-700 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                إعادة المحاولة
              </button>
              <button
                type="button"
                onClick={this.handleGoHome}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-bold hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <Home className="w-4 h-4" />
                الصفحة الرئيسية
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
