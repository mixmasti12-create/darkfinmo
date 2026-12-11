/**
 * Exact artifact source inventory for the four approved Browser WebLLM models.
 *
 * Small JSON resources are verified as Git blob objects (SHA-1 + exact size)
 * at immutable repository revisions. Large tensor shards are verified by
 * Hugging Face LFS SHA-256 object IDs + exact size. Runtime verification also
 * calculates SHA-256 over every byte actually returned from Cache Storage.
 * This source inventory is not an attestation until the worker cache gate
 * verifies all expected bytes during the current model load.
 */
export const BROWSER_MODEL_SOURCE_INVENTORY = Object.freeze({
  "schemaVersion": 1,
  "source": "Hugging Face immutable repository tree API; files resolved by pinned model revisions",
  "models": {
    "Llama-3.2-1B-Instruct-q4f16_1-MLC": {
      "modelId": "Llama-3.2-1B-Instruct-q4f16_1-MLC",
      "revision": "2a37b0a5ecb622d51ddc2fac74de0b95872affd7",
      "repository": "mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC",
      "config": {
        "path": "mlc-chat-config.json",
        "size": 2329,
        "gitBlobSha1": "8d9ffe829f2787c0b809ab20d4d93cd00c4385a0"
      },
      "tokenizer": {
        "path": "tokenizer.json",
        "size": 9085657,
        "gitBlobSha1": "5cc5f00a5b203e90a27a3bd60d1ec393b07971e8"
      },
      "tensorCache": {
        "path": "tensor-cache.json",
        "size": 67081,
        "gitBlobSha1": "bb1512a5080d3ea19199445f7461882c70e5c147"
      },
      "weights": [
        {
          "path": "params_shard_0.bin",
          "size": 131334144,
          "sha256": "17f0334f88adb9a6a23cc702b1fd895e6a159d164eae2520358c8c1d3fccc9ed"
        },
        {
          "path": "params_shard_1.bin",
          "size": 16777216,
          "sha256": "76b9e11e8fdb82d6d3edbba334bbf59f6fd080e8138baf6bca956af9c886c956"
        },
        {
          "path": "params_shard_2.bin",
          "size": 31498240,
          "sha256": "203ba6b3283b604a8200a1f06051f85c5a9003a606ba89c2f5d47ce9d08ee2fa"
        },
        {
          "path": "params_shard_3.bin",
          "size": 30679040,
          "sha256": "e1bc66ba5102f6971c0ff430234405a3a5831f13ff88301f02094fe50cb0764a"
        },
        {
          "path": "params_shard_4.bin",
          "size": 32116736,
          "sha256": "19d1b44307b23060f5f3acee5a0b5abf22fcfea4a3d2e8f4469d00aeec5a4ce3"
        },
        {
          "path": "params_shard_5.bin",
          "size": 16777216,
          "sha256": "aa2a7f2ec3a7f3ac0c42e698bec4a3ce30e8ebfabe1f9d7f4bede1ddbb92e1e8"
        },
        {
          "path": "params_shard_6.bin",
          "size": 25444352,
          "sha256": "2a2d03e4a918dbd3ac1899fb155147013959edbd5cf233947d6900936fc7a419"
        },
        {
          "path": "params_shard_7.bin",
          "size": 31854592,
          "sha256": "0918287f31f10dd760ed405ca10571dce9fcb621f42978cd3b5c0d2dce6b4304"
        },
        {
          "path": "params_shard_8.bin",
          "size": 30679040,
          "sha256": "a34bdd87a4d0ccb5baec1e5bfbd66bb407d04bb3d8d966d53c8bff9ebcae5093"
        },
        {
          "path": "params_shard_9.bin",
          "size": 32116736,
          "sha256": "a9b2a284c794fc23919a74210ec5cda44f9068126e37ad33c7547c812954cd01"
        },
        {
          "path": "params_shard_10.bin",
          "size": 16777216,
          "sha256": "bf02d53bd89d7c7f46b2f64d9d851cdf1b4a4dd1b873369e633e97056307f8d5"
        },
        {
          "path": "params_shard_11.bin",
          "size": 25444352,
          "sha256": "578a5f48dac3bc367c8ad2b3da30148686366f1b5d626de2e4083a115a985e67"
        },
        {
          "path": "params_shard_12.bin",
          "size": 31854592,
          "sha256": "1237ea88c9640ad3498cb59222c2a3a1d5ec47fa91a52c409f1ad9b53a4ada59"
        },
        {
          "path": "params_shard_13.bin",
          "size": 30679040,
          "sha256": "42e95969cf75ffce16661b77704cdb556dcc499070b026ce8f350235348e5584"
        },
        {
          "path": "params_shard_14.bin",
          "size": 32116736,
          "sha256": "d7c96577cee90e7254a18af800480c249e0860b3b887e0497647032ea4eb1c59"
        },
        {
          "path": "params_shard_15.bin",
          "size": 16777216,
          "sha256": "88cf9a9d4a903b765e17528be0462be1abd6b328de02b830b8d37e32deb55fbc"
        },
        {
          "path": "params_shard_16.bin",
          "size": 25444352,
          "sha256": "aac1472bd13261a475c06e3aaa5fc87dd78b5a2c97a2cdac7ace244158e5035e"
        },
        {
          "path": "params_shard_17.bin",
          "size": 31854592,
          "sha256": "e8b201b70ba99337c84fe9611e18f1e48564a273168cf5cdb6fcb173dfec749c"
        },
        {
          "path": "params_shard_18.bin",
          "size": 30679040,
          "sha256": "ed30fdf696b521b2ed18d91933d965f9aaecf23601d1f5b0a215598cc2bfae69"
        },
        {
          "path": "params_shard_19.bin",
          "size": 32116736,
          "sha256": "d93f253fdf638757eb0003d7d9b0f75ae7c9c4e36323c5df5f486dcde9790249"
        },
        {
          "path": "params_shard_20.bin",
          "size": 16777216,
          "sha256": "2bcd8a5d7a3841cc9ded6b3d46fe63adb845dbabf83ee08164b8676161e8cd6a"
        },
        {
          "path": "params_shard_21.bin",
          "size": 25444352,
          "sha256": "2b0072e9cbdc7698cf2eefe9355e2281b1a817f58894f1b3b2f15e103de799c3"
        }
      ]
    },
    "Llama-3.2-1B-Instruct-q4f32_1-MLC": {
      "modelId": "Llama-3.2-1B-Instruct-q4f32_1-MLC",
      "revision": "a949835e0f9a65335bd834db02a44cf8fae34020",
      "repository": "mlc-ai/Llama-3.2-1B-Instruct-q4f32_1-MLC",
      "config": {
        "path": "mlc-chat-config.json",
        "size": 2329,
        "gitBlobSha1": "f0e3a98b2d38b9bc78574da8bd4780d7b0bd4672"
      },
      "tokenizer": {
        "path": "tokenizer.json",
        "size": 9085657,
        "gitBlobSha1": "5cc5f00a5b203e90a27a3bd60d1ec393b07971e8"
      },
      "tensorCache": {
        "path": "tensor-cache.json",
        "size": 67081,
        "gitBlobSha1": "622717de1ecebf2f816061c7c294f357f3909df9"
      },
      "weights": [
        {
          "path": "params_shard_0.bin",
          "size": 131334144,
          "sha256": "c93344d30f248b83096f6528db6acccbd373bd2bdfec25cab5e7482505c0320b"
        },
        {
          "path": "params_shard_1.bin",
          "size": 16777216,
          "sha256": "ba4882bdc7778aa73cbe03e7533ab60606bfefb8855b5312764dfb703e868276"
        },
        {
          "path": "params_shard_2.bin",
          "size": 31498240,
          "sha256": "e5b3f8264811dcfa2578bb5dd67cf4282ff3d360cfd41c2bcec6c49088fc356b"
        },
        {
          "path": "params_shard_3.bin",
          "size": 30679040,
          "sha256": "cd3bed09ce74cc0c5f1c998a2780848cb224de345fb7b637633dc9ea33a4bd79"
        },
        {
          "path": "params_shard_4.bin",
          "size": 32116736,
          "sha256": "4d256e7a0ececd8fc697388417cddbf304c56acdfdec6a5e02b7f2bc8d287e4b"
        },
        {
          "path": "params_shard_5.bin",
          "size": 16777216,
          "sha256": "caad36282f3a2d5424f844d481d678a57edbdba1ce1b0d2dcb2bfcdd187fc2d9"
        },
        {
          "path": "params_shard_6.bin",
          "size": 25444352,
          "sha256": "ba7255a60854750c269a485bc94ab4957eeeb91f3f6be68a01789abd1a312db6"
        },
        {
          "path": "params_shard_7.bin",
          "size": 31854592,
          "sha256": "2992779d16cbef5e24acd99703d3d16addd11d9a35be182d4279caaf0ea7dfb9"
        },
        {
          "path": "params_shard_8.bin",
          "size": 30679040,
          "sha256": "7bf012434355fbe342fb57fd1fca36e25693f4975d70ceef85611a31130b2bd6"
        },
        {
          "path": "params_shard_9.bin",
          "size": 32116736,
          "sha256": "9b4dc1c56a7274781c6e45b5bf6a5f6bdb3ddf4647ba1f5e2d5686e60cfbf87f"
        },
        {
          "path": "params_shard_10.bin",
          "size": 16777216,
          "sha256": "90d6925f3623605576a7be04a1f15547d4b47244e61ccaffaf315d3d8a0f6145"
        },
        {
          "path": "params_shard_11.bin",
          "size": 25444352,
          "sha256": "7301647414d98b5890cb4bad794442b10445ed97e03b28ffaf0ee90270dc97ac"
        },
        {
          "path": "params_shard_12.bin",
          "size": 31854592,
          "sha256": "9fbfe92ad0eb86809e9525824102ceff8200cab639cdd37fb9892322f75381b8"
        },
        {
          "path": "params_shard_13.bin",
          "size": 30679040,
          "sha256": "dcf52d3a1bc7aeb1dc96dac92be7885908a1196b2e65b3d7b9c66b4e64f9613e"
        },
        {
          "path": "params_shard_14.bin",
          "size": 32116736,
          "sha256": "e5bf82773bce19d65d9d8655d08d1f7ee047f60d950ed81a1145798e3391a3aa"
        },
        {
          "path": "params_shard_15.bin",
          "size": 16777216,
          "sha256": "38bcbcddbda9cc72f0ca703a7e0e3af6598a80f67df39f76675a989946986c8f"
        },
        {
          "path": "params_shard_16.bin",
          "size": 25444352,
          "sha256": "d77696925172fe9ca1207444eb799c47fd3365de28d3f9cc96bfb45d869bfe60"
        },
        {
          "path": "params_shard_17.bin",
          "size": 31854592,
          "sha256": "00e092346ef08f23ee796a9d07aa58f4de68cc9a8bcd3ff8102f923d456efe14"
        },
        {
          "path": "params_shard_18.bin",
          "size": 30679040,
          "sha256": "0684503c0dd5b6ed1ccfc85dac87de534e88d74efcf0d6c50e721e970a8eeeea"
        },
        {
          "path": "params_shard_19.bin",
          "size": 32116736,
          "sha256": "a822f3543a9962a1347baac1271a5350b21d2fb01e9b2f1f8f16d22e0ceb146e"
        },
        {
          "path": "params_shard_20.bin",
          "size": 16777216,
          "sha256": "d0b1ef742915c2047db93480cc1591f5310ac3bf3d93fc3f1d12473fe428e5c0"
        },
        {
          "path": "params_shard_21.bin",
          "size": 25444352,
          "sha256": "57fd58bfdec306f3848d5381258d004dd6aa7ddd474cad9138b51d5adb68159c"
        }
      ]
    },
    "SmolLM2-360M-Instruct-q4f16_1-MLC": {
      "modelId": "SmolLM2-360M-Instruct-q4f16_1-MLC",
      "revision": "3a622fd89e0216e8bb10c410c007c786baa8a033",
      "repository": "mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC",
      "config": {
        "path": "mlc-chat-config.json",
        "size": 2021,
        "gitBlobSha1": "cf7206379d83793b22ba149cdce7ff4d8ce09f15"
      },
      "tokenizer": {
        "path": "tokenizer.json",
        "size": 2104556,
        "gitBlobSha1": "f922b1797f0c88e71addc8393787831f2477a4bd"
      },
      "tensorCache": {
        "path": "tensor-cache.json",
        "size": 124230,
        "gitBlobSha1": "7b6cf40ab27adaeb2cc70e7586aa784abfe2b972"
      },
      "weights": [
        {
          "path": "params_shard_0.bin",
          "size": 33459840,
          "sha256": "5d5807a95573ed1d72e8c7f2bac2911ba1ad78bb486ab9745693eb51e8b7616c"
        },
        {
          "path": "params_shard_1.bin",
          "size": 33200640,
          "sha256": "7f6901def1d79db3c3eabca3e271ce7af131d3bec599971b98ad66f3cdbc3729"
        },
        {
          "path": "params_shard_2.bin",
          "size": 33200640,
          "sha256": "bb2d45b7b35602e0667575de94f750dd1ec5cd5d01a840c2f2fb9bdc553fc66a"
        },
        {
          "path": "params_shard_3.bin",
          "size": 33200640,
          "sha256": "0f5c419205d2d03508dbd10f937c1508902ae4ea5330a6493b3e2e7ef0df7ed0"
        },
        {
          "path": "params_shard_4.bin",
          "size": 33200640,
          "sha256": "959bd10c37b9634a077e636be15e59059bea6a9a152de2e7bab81d248d0644e6"
        },
        {
          "path": "params_shard_5.bin",
          "size": 33200640,
          "sha256": "99c3b1c9ef35f322013e07c607ae9c271e5895138e347a7e60acbbe1645407e8"
        },
        {
          "path": "params_shard_6.bin",
          "size": 4151040,
          "sha256": "09b74f2ad1f35fcacc6567b6b6b0fc4a69dd6191dd94fad413a252096693c8c2"
        }
      ]
    },
    "SmolLM2-360M-Instruct-q4f32_1-MLC": {
      "modelId": "SmolLM2-360M-Instruct-q4f32_1-MLC",
      "revision": "1e6b2ca3684e2bc8a6d39eb36e8d6cd51eb12bda",
      "repository": "mlc-ai/SmolLM2-360M-Instruct-q4f32_1-MLC",
      "config": {
        "path": "mlc-chat-config.json",
        "size": 2021,
        "gitBlobSha1": "9f2bccf699b93033af36211f633e381a887fc976"
      },
      "tokenizer": {
        "path": "tokenizer.json",
        "size": 2104556,
        "gitBlobSha1": "f922b1797f0c88e71addc8393787831f2477a4bd"
      },
      "tensorCache": {
        "path": "tensor-cache.json",
        "size": 124230,
        "gitBlobSha1": "f7e7dd4de912cda43a1c910249a7f4cd32d71710"
      },
      "weights": [
        {
          "path": "params_shard_0.bin",
          "size": 33459840,
          "sha256": "65a16852a3537d8690e2145a5d438e8bbca53f6a5d367ee38bb5ace215910a2e"
        },
        {
          "path": "params_shard_1.bin",
          "size": 33200640,
          "sha256": "212c7c931a324fa02c9c60f295e0ea523c8256e2daf99bcf983237fe3294fdbe"
        },
        {
          "path": "params_shard_2.bin",
          "size": 33200640,
          "sha256": "f24d3b8e58c26719bd9d951dc60907f6bede7c39d15c2b0e9479238fa8f2a1aa"
        },
        {
          "path": "params_shard_3.bin",
          "size": 33200640,
          "sha256": "cb80fe8b1e636da1b5097fbc4c782f7fb40c7ad5b705c09463cdbf1c110a0342"
        },
        {
          "path": "params_shard_4.bin",
          "size": 33200640,
          "sha256": "86807f710055b7d98fe3f4ab66a1d65e2d3d675556705b27c4f7b0b56ced02b2"
        },
        {
          "path": "params_shard_5.bin",
          "size": 33200640,
          "sha256": "f706cd8d4096d7bce669f8f8e508a530f101848b3daa6052a62c5942d66cab48"
        },
        {
          "path": "params_shard_6.bin",
          "size": 4151040,
          "sha256": "4c8666de839e1de48bc7b1344985a230d8904b03def1bdcc722595ce7449aad0"
        }
      ]
    }
  }
});

export function getBrowserModelSourceInventory(modelId) {
  return BROWSER_MODEL_SOURCE_INVENTORY.models[modelId] ?? null;
}
