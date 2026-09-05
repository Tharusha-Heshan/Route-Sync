import React, { useState } from 'react';
import { auth } from '../../lib/firebase';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { Bus, Key, Mail, AlertCircle, ArrowRight, UserPlus } from 'lucide-react';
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
      if (err.code === 'auth/invalid-credential') msg = 'Invalid email or password.';
      if (err.code === 'auth/email-already-in-use') msg = 'An account with this email already exists.';
      if (err.code === 'auth/weak-password') msg = 'Password should be at least 6 characters.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-header">
        <div className="auth-icon-badge">
          <Bus size={32} className="auth-icon" />
        </div>
        <h2 className="auth-title">
          {isLogin ? 'Owner Portal Login' : 'Register as Owner'}
        </h2>
        <p className="auth-subtitle">
          Secure access to manage your bus fleet
        </p>
      </div>

      {error && (
        <div className="auth-error-banner">
          <AlertCircle size={16} />
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="register-form">
        <div className="form-group">
          <label>Email Address</label>
          <div className="auth-input-wrapper">
            <Mail size={16} className="auth-input-icon" />
            <input
              type="email"
              placeholder="operator@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="auth-input-with-icon"
            />
          </div>
        </div>

        <div className="form-group">
          <label>Password</label>
          <div className="auth-input-wrapper">
            <Key size={16} className="auth-input-icon" />
            <input
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              className="auth-input-with-icon"
            />
          </div>
        </div>

        <button 
          type="submit" 
          className="register-btn auth-submit-btn" 
          disabled={loading || !email || !password}
        >
          {loading ? 'Authenticating...' : (
            <>
              {isLogin ? 'Sign In Securely' : 'Create Owner Account'}
              {isLogin ? <ArrowRight size={16} /> : <UserPlus size={16} />}
            </>
          )}
        </button>
      </form>

      <div className="auth-footer">
        <span className="auth-footer-text">
          {isLogin ? "Don't have an account? " : "Already an owner? "}
        </span>
        <button 
          onClick={() => { setIsLogin(!isLogin); setError(null); }}
          className="auth-toggle-btn"
        >
          {isLogin ? 'Sign up here' : 'Sign in instead'}
        </button>
      </div>
    </div>
  );
}
