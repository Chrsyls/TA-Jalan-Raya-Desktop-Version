module.exports = {
  contracts_directory: './contracts',
  contracts_build_directory: './build/contracts',
  migrations_directory: './migrations',
  test_directory: './test',
  networks: {
    development: {
      host: '127.0.0.1',
      port: 7545,
      network_id: '5777'
    }
  },
  compilers: {
    solc: {
      version: './node_modules/solc/soljson.js',
      settings: {
        evmVersion: 'paris',
        optimizer: {
          enabled: true,
          runs: 200
        }
      }
    }
  }
};
