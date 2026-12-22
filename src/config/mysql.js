const mysqlConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'gestion_docente_dos'
};

const socketPath = String(process.env.DB_SOCKET_PATH || '').trim();
if (socketPath) mysqlConfig.socketPath = socketPath;

module.exports = mysqlConfig;
