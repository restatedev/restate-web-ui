interface Env {
  VERSION: string;
  WORKTREE_BRANCH: string;
  [key: string]: string & {};
}

declare var env: Env;

declare module '*.css';
