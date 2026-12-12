module.exports = {
  apps: [
    {
      name: "task-list-divisi",
      script: "./node_modules/next/dist/bin/next",
      args: "start -H 127.0.0.1 -p 3000",
      cwd: __dirname,
      // WAJIB mode fork (1 instance) untuk SQLite WAL; DILARANG mode cluster
      exec_mode: "fork",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "512M",
      env: {
        NODE_ENV: "production",
        PORT: 3000,
      },
    },
  ],
};
