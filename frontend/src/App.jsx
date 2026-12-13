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

export default function App() {
  return (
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
  )
}
