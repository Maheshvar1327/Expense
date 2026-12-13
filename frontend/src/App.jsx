import React from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { AppProvider } from './context/AppContext'
import AIAssistant from './pages/AIAssistant'
import AnalyticsPage from './pages/AnalyticsPage'
import Dashboard from './pages/Dashboard'
import ExpensesPage from './pages/ExpensesPage'
import LandingPage from './pages/LandingPage'
import ReceiptScanner from './pages/ReceiptScanner'
import ReportCenter from './pages/ReportCenter'
import ReviewCenter from './pages/ReviewCenter'
import SettingsPage from './pages/SettingsPage'

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, errorMessage: '' }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error?.message || 'Unexpected UI error' }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#f1f4fb] p-6">
          <div className="max-w-md w-full bg-white rounded-2xl border border-rose-200 p-6 shadow-elevated">
            <h2 className="text-lg font-bold text-navy-900">Something went wrong</h2>
            <p className="mt-2 text-sm text-slate-600">{this.state.errorMessage}</p>
            <button
              onClick={() => window.location.reload()}
              className="btn-violet mt-4"
            >
              Reload ExpenseMate AI
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route
              path="/dashboard"
              element={
                <Layout>
                  <Dashboard />
                </Layout>
              }
            />
            <Route
              path="/scanner"
              element={
                <Layout>
                  <ReceiptScanner />
                </Layout>
              }
            />
            <Route
              path="/expenses"
              element={
                <Layout>
                  <ExpensesPage />
                </Layout>
              }
            />
            <Route
              path="/review"
              element={
                <Layout>
                  <ReviewCenter />
                </Layout>
              }
            />
            <Route
              path="/assistant"
              element={
                <Layout>
                  <AIAssistant />
                </Layout>
              }
            />
            <Route
              path="/analytics"
              element={
                <Layout>
                  <AnalyticsPage />
                </Layout>
              }
            />
            <Route
              path="/reports"
              element={
                <Layout>
                  <ReportCenter />
                </Layout>
              }
            />
            <Route
              path="/settings"
              element={
                <Layout>
                  <SettingsPage />
                </Layout>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AppProvider>
    </ErrorBoundary>
  )
}
