import React, { useState } from 'react';
import { auth } from '../../lib/firebase';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { Key, Mail, AlertCircle } from 'lucide-react';
import './FirebaseAuth.css';

export default function FirebaseAuth() {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (isLogin) {
        await signInWithEmailAndPassword(auth, email, password);
      } else {
        await createUserWithEmailAndPassword(auth, email, password);
      }
    } catch (err) {
      console.error("Auth Error:", err);
      let msg = err.message;
      if (err.code === 'auth/invalid-credential') msg = 'That email and password do not match';
      if (err.code === 'auth/email-already-in-use') msg = 'An account with this email already exists. Sign in instead';
      if (err.code === 'auth/weak-password') msg = 'Use at least 6 characters for your password';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-card ui-enter">
      <header className="auth-head">
        <h1 className="auth-title">{isLogin ? "Sign in to your bus" : "Create an owner account"}</h1>
        <p className="ui-section-hint">
          {isLogin
            ? "Share your bus location with passengers waiting along your route"
            : "Register once, then share your location from your phone on every trip"}
        </p>
      </header>

      {error && (
        <div className="ui-notice ui-notice--error" role="alert">
          <AlertCircle size={16} />
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="auth-form">
        <div className="ui-field">
          <label className="ui-label" htmlFor="auth-email">
            Email
          </label>
          <div className="ui-input-group">
            <Mail size={16} />
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="ui-input"
            />
          </div>
        </div>

        <div className="ui-field">
          <label className="ui-label" htmlFor="auth-password">
            Password
          </label>
          <div className="ui-input-group">
            <Key size={16} />
            <input
              id="auth-password"
              type="password"
              autoComplete={isLogin ? "current-password" : "new-password"}
              placeholder={isLogin ? "Your password" : "At least 6 characters"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              className="ui-input"
            />
          </div>
        </div>

        <button
          type="submit"
          className="ui-btn ui-btn--primary ui-btn--lg ui-btn--block"
          disabled={loading || !email || !password}
        >
          {loading ? (
            <>
              <span className="ui-spinner" />
              {isLogin ? "Signing in" : "Creating account"}
            </>
          ) : isLogin ? (
            "Sign in"
          ) : (
            "Create account"
          )}
        </button>
      </form>

      <p className="auth-switch">
        {isLogin ? "New to BusTrack?" : "Already have an account?"}{" "}
        <button
          type="button"
          onClick={() => {
            setIsLogin(!isLogin);
            setError(null);
          }}
          className="auth-switch-btn"
        >
          {isLogin ? "Create an account" : "Sign in"}
        </button>
      </p>
    </div>
  );
}
